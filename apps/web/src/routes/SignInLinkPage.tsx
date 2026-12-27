// Opened from a sign-in link the admin made: signs in by itself, once. Someone
// already signed in is asked first, so trying a link neither uses it up nor
// signs them out.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';

export function SignInLinkPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me() });
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const sent = useRef(false);

  const signIn = useCallback(async () => {
    if (sent.current) return;
    sent.current = true;
    setError('');
    setOffline(false);
    try {
      await api.useLoginLink(token);
      // Loaded afresh: nothing of who was here before stays, and Back doesn't return to the link.
      location.replace('/');
    } catch (e) {
      sent.current = false;
      setOffline(!(e instanceof ApiError));
      setError(e instanceof ApiError ? e.message : 'Could not reach Sang. Check your connection and try again.');
    }
  }, [token]);

  const name = me?.user?.name;
  const ready = Boolean(me && !me.user);
  useEffect(() => {
    if (ready) void signIn();
  }, [ready, signIn]);

  return (
    <div className="flex min-h-dvh flex-col overflow-y-auto bg-background px-5 py-6 text-foreground">
      <div className="my-auto mx-auto w-full max-w-[340px] space-y-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <img src="/icons/icon.svg" alt="Sang" className="h-16 w-16 rounded-2xl" />
          <h1 className="text-2xl font-bold tracking-tight">{error ? 'That didn’t work' : name ? 'Already signed in' : 'Signing you in…'}</h1>
          <p role={error ? 'alert' : 'status'} className="text-sm text-muted-foreground">
            {error || (name ? `You’re signed in as ${name}. This link signs in the account it was made for instead.` : 'One moment.')}
          </p>
        </div>
        {(error || name) && (
          <div className="space-y-2.5">
            {name && (
              <Button type="button" className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={() => void navigate({ to: '/' })}>
                Continue as {name}
              </Button>
            )}
            {(offline || (name && !error)) && (
              <Button type="button" variant="secondary" className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={() => void signIn()}>
                {offline ? 'Try again' : 'Use the link'}
              </Button>
            )}
            {!name && !offline && (
              <Button type="button" className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={() => void navigate({ to: '/login' })}>
                Sign in with a password
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
