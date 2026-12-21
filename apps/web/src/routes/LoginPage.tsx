import * as React from 'react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge, Input } from '@/components/ui/primitives';

export function LoginPage({ inviteCode = '' }: { inviteCode?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = useSearch({ strict: false }) as { next?: string };

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => api.me(),
  });

  const { data: inviteCheck, isLoading: inviteChecking } = useQuery({
    queryKey: ['invite-check', inviteCode],
    queryFn: () => api.checkInvite(inviteCode),
    enabled: Boolean(inviteCode),
    retry: false,
  });

  const inviteInvalid = Boolean(inviteCode && !inviteChecking && inviteCheck && !inviteCheck.valid);
  const inviteInvalidMsg =
    inviteCheck?.reason === 'used'
      ? 'This one-time invite link has already been used.'
      : inviteCheck?.reason === 'expired'
        ? 'This one-time invite link has expired.'
        : 'This invite link is no longer valid.';

  const [mode, setMode] = useState<'login' | 'signup'>(inviteCode ? 'signup' : 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!inviteCode && me?.first) setMode('signup');
  }, [inviteCode, me?.first]);

  const safeNext =
    typeof search?.next === 'string' && search.next.startsWith('/') && !search.next.startsWith('//')
      ? search.next
      : '/';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await api.signup({
          username: username.trim().toLowerCase(),
          password,
          ...(inviteCode ? { invite: inviteCode } : {}),
          ...(setupCode ? { code: setupCode } : {}),
        });
      } else {
        await api.login(username.trim().toLowerCase(), password);
      }
      await qc.invalidateQueries({ queryKey: ['me'] });
      void navigate({ to: safeNext as '/' });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach Sang');
    } finally {
      setSubmitting(false);
    }
  };

  const signedInAsInvite = Boolean(inviteCode && me?.user);

  const signOutForInvite = async () => {
    await api.logout().catch(() => {});
    await qc.invalidateQueries({ queryKey: ['me'] });
  };

  return (
    <div className="flex min-h-dvh flex-col overflow-y-auto bg-background px-5 py-6 text-foreground">
      <div className="my-auto mx-auto w-full max-w-[340px] space-y-5">
        <div className="flex flex-col items-center text-center gap-2">
          <img src="/icons/icon.svg" alt="Sang" className="h-16 w-16 rounded-2xl" />
          <h1 className="text-2xl font-bold tracking-tight">
            {signedInAsInvite
              ? 'Already signed in'
              : mode === 'signup'
                ? (me?.first ? 'Set up Sang' : 'Join Sang')
                : 'Sign in to Sang'}
          </h1>
          {inviteCode && !signedInAsInvite && (
            <Badge variant={inviteInvalid ? 'warn' : 'default'}>
              {inviteInvalid ? 'Invite unavailable' : 'One-time invite'}
            </Badge>
          )}
          <p className="text-sm text-muted-foreground">
            {signedInAsInvite
              ? `You’re currently signed in as ${me?.user?.name}. Sign out first to create a new account with this invite link.`
              : inviteInvalid
                ? inviteInvalidMsg
                : inviteCode
                  ? 'Pick a username and password to create your account.'
                  : me?.first
                    ? 'Make the first account: it runs this Sang. You need the setup code.'
                    : 'Sign in to watch together, manage rooms and shared libraries.'}
          </p>
        </div>

        {signedInAsInvite ? (
          <div className="space-y-2.5">
            <Button
              type="button"
              className="w-full h-11 rounded-xl text-[15px] font-semibold"
              onClick={() => void navigate({ to: '/' })}
            >
              Continue as {me?.user?.name}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="w-full h-11 rounded-xl text-[15px] font-semibold"
              onClick={() => void signOutForInvite()}
            >
              Sign out &amp; redeem invite
            </Button>
          </div>
        ) : inviteInvalid ? (
          <div className="space-y-3 text-center">
            <p className="text-xs text-muted-foreground">
              Ask the admin for a fresh invite link, or sign in if you already have an account.
            </p>
            <Button
              type="button"
              className="w-full h-11 rounded-xl text-[15px] font-semibold"
              onClick={() => void navigate({ to: '/login' })}
            >
              Sign in
            </Button>
          </div>
        ) : (
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="auth-user" className="text-xs font-medium text-muted-foreground">
              Username
            </label>
            <Input
              id="auth-user"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Username"
              required
              autoFocus
              minLength={2}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-pw" className="text-xs font-medium text-muted-foreground">
              Password
            </label>
            <div className="relative">
              <Input
                id="auth-pw"
                type={showPw ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder={mode === 'signup' ? 'Password (8+ characters)' : 'Password'}
                required
                minLength={8}
                className="pr-10"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                aria-label={showPw ? 'Hide password' : 'Show password'}
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Only the very first account needs the setup code (the server checks it then and only then). */}
          {mode === 'signup' && !inviteCode && me?.first && (
            <div className="space-y-1">
              <label htmlFor="auth-code" className="text-xs font-medium text-muted-foreground">
                Setup code
              </label>
              <Input
                id="auth-code"
                autoComplete="off"
                placeholder="Setup code"
                value={setupCode}
                onChange={(e) => setSetupCode(e.target.value)}
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-center text-xs font-medium text-[var(--bad)]">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full h-11 rounded-xl text-[15px] font-semibold" disabled={submitting || inviteChecking}>
            {submitting ? 'Please wait…' : inviteChecking ? 'Checking invite…' : mode === 'signup' ? 'Create account' : 'Sign in'}
          </Button>
        </form>
        )}

        {inviteCode && !inviteInvalid && !signedInAsInvite && (
          <div className="text-center">
            <Link to="/login" className="text-sm font-medium text-[var(--link)] hover:underline">
              Already have an account? Sign in
            </Link>
          </div>
        )}

        {!inviteCode && me?.signups && !me?.first && (
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'login' ? 'signup' : 'login'))}
            className="w-full text-center text-sm font-medium text-[var(--link)] hover:underline cursor-pointer"
          >
            {mode === 'login' ? 'New here? Make an account' : 'Have an account? Sign in'}
          </button>
        )}
      </div>
    </div>
  );
}
