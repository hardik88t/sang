import * as React from 'react';
import { useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Sparkles } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge, Card, Input } from '@/components/ui/primitives';

export function LoginPage({ inviteCode = '' }: { inviteCode?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = useSearch({ strict: false }) as { next?: string };

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => api.me(),
  });

  const [mode, setMode] = useState<'login' | 'signup'>(inviteCode ? 'signup' : 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const safeNext = typeof search?.next === 'string' && search.next.startsWith('/') && !search.next.startsWith('//')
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

  return (
    <div className="min-h-dvh flex items-center justify-center p-5 bg-[radial-gradient(circle_at_50%_0%,rgba(255,185,56,0.14),transparent_55%)]">
      <Card className="w-full max-w-sm p-6 space-y-5">
        <div className="flex flex-col items-center text-center gap-2">
          <img src="/icons/icon.svg" alt="Sang" className="h-14 w-14 rounded-2xl shadow-md" />
          <h1 className="text-xl font-bold tracking-tight">
            {mode === 'signup' ? 'Join Sang' : 'Sign in to Sang'}
          </h1>
          {inviteCode && (
            <Badge variant="primary">
              <Sparkles className="h-3 w-3" /> One-time invite
            </Badge>
          )}
          <p className="text-sm text-muted-foreground">
            {inviteCode
              ? 'Pick a username and password to create your account.'
              : 'Watch films together in sync, manage rooms and shared libraries.'}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="auth-user" className="text-xs font-medium text-muted-foreground">Username</label>
            <Input
              id="auth-user"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="e.g. asha"
              required
              minLength={2}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-pw" className="text-xs font-medium text-muted-foreground">Password</label>
            <div className="relative">
              <Input
                id="auth-pw"
                type={showPw ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder="8+ characters"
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
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === 'signup' && !inviteCode && !me?.signups && (
            <div className="space-y-1">
              <label htmlFor="auth-code" className="text-xs font-medium text-muted-foreground">Setup code (first admin only)</label>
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
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
          </Button>
        </form>

        {!inviteCode && me?.signups && (
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'login' ? 'signup' : 'login'))}
            className="w-full text-center text-xs font-semibold text-primary hover:underline cursor-pointer"
          >
            {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
        )}
      </Card>
    </div>
  );
}
