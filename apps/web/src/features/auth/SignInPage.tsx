import { type Me, type RouteInput, routes } from '@sang/protocol';
import { t } from '@sang/words';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { api, ask, sentence } from '@/app/api.ts';
import { meQuery } from '@/app/queries.ts';
import { DeadLink, Looking, SignIn, SignInLink } from '@/screens/entry/Entry.tsx';
import { useEnter, useWord } from './entering.ts';
import { NewAccount } from './NewAccount.tsx';

export function SignInPage() {
  const word = useWord();
  const me = useQuery(meQuery);
  if (word) return <ByLink word={word} current={me.data?.viewer?.username} />;
  // Nothing yet, rather than a form that turns into another one.
  if (me.isPending) return null;
  // A developer's name is enough, also for the first one.
  if (me.data?.first && !import.meta.env.DEV) return <NewAccount first />;
  return <ByPassword signUps={me.data?.signUps ?? false} />;
}

function ByPassword({ signUps }: { signUps: boolean }) {
  const { to } = useSearch({ from: '/signin' });
  const [joining, setJoining] = useState(false);
  const enter = useEnter();
  const signIn = useMutation({ mutationFn: send, onSuccess: (me) => enter(me, to) });
  if (joining) return <NewAccount to={to} />;
  return (
    <SignIn
      busy={signIn.isPending}
      error={signIn.error && sentence(signIn.error)}
      signUps={signUps}
      onSignUp={() => setJoining(true)}
      nameIsEnough={import.meta.env.DEV}
      onSignIn={(username, password) => signIn.mutate({ username, password })}
      {...(to?.startsWith('/r/') ? { why: t('Sign in to open the room.') } : {})}
    />
  );
}

async function send(who: RouteInput<typeof routes.auth.signIn>): Promise<Me> {
  if (import.meta.env.DEV && !who.password) {
    // On a developer's machine a name is enough: apps/server/src/auth/dev.ts.
    await fetch('/api/dev/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: who.username }),
    });
    return api(routes.auth.me, {});
  }
  return api(routes.auth.signIn, who);
}

/** It asks first: whoever opens a link should see whose account they are about to use. */
function ByLink({ word, current }: { word: string; current?: string | undefined }) {
  const enter = useEnter();
  const navigate = useNavigate();
  const link = useQuery(ask(routes.auth.lookAtLink, { word }));
  const signIn = useMutation({
    mutationFn: () => api(routes.auth.signInByLink, { word }),
    onSuccess: (me) => enter(me),
  });
  if (!link.data) return <Looking failed={link.error && sentence(link.error)} onRetry={() => void link.refetch()} />;
  if (link.data.is === 'invite') return <Navigate to="/invite" hash={word} replace />;
  if (link.data.is !== 'signin')
    return <DeadLink why={link.data.is} onSignIn={() => void navigate({ to: '/signin', hash: '', replace: true })} />;
  return (
    <SignInLink
      name={link.data.username}
      busy={signIn.isPending}
      error={signIn.error && sentence(signIn.error)}
      onUse={() => signIn.mutate()}
      onStay={() => void navigate({ to: '/', replace: true })}
      {...(current ? { current } : {})}
    />
  );
}
