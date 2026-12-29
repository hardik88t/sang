import { type Me, type RouteInput, routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import type { FormEvent } from 'react';
import { api, ask } from '../../app/api.ts';
import { meQuery } from '../../app/queries.ts';
import { NewAccount } from './NewAccount.tsx';
import { Field, Page, Send, typed, useEnter, useWord } from './parts.tsx';

// Owner: the sign-in thread.
export function SignInPage() {
  const word = useWord();
  const me = useQuery(meQuery);
  if (word) return <ByLink word={word} />;
  return me.data?.first ? <First /> : <ByPassword />;
}

function ByPassword() {
  const { to } = useSearch({ from: '/signin' });
  const enter = useEnter();
  const signIn = useMutation({ mutationFn: send, onSuccess: (me) => enter(me, to) });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    signIn.mutate({ username: typed(form, 'username'), password: typed(form, 'password') });
  };
  return (
    <Page title="Sang">
      <form className="grid gap-3" onSubmit={submit}>
        <Field autoCapitalize="none" autoComplete="username" label="Username" name="username" spellCheck={false} />
        <Field
          autoComplete="current-password"
          label="Password"
          name="password"
          required={!import.meta.env.DEV}
          type="password"
        />
        <Send disabled={signIn.isPending}>Sign in</Send>
        <p role="alert">{signIn.error?.message}</p>
      </form>
      <p className="text-soft text-sm">
        Use the name and password you have on Sang. New here, or forgot the password? Ask the admin for a link.
      </p>
    </Page>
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
function ByLink({ word }: { word: string }) {
  const enter = useEnter();
  const link = useQuery(ask(routes.auth.lookAtLink, { word }));
  const signIn = useMutation({
    mutationFn: () => api(routes.auth.signInByLink, { word }),
    onSuccess: (me) => enter(me),
  });
  if (link.isPending) return <Page title="Sang">Looking at your link…</Page>;
  const problem = link.error?.message ?? signIn.error?.message;
  if (problem || link.data?.is !== 'signin')
    return (
      <Page title="This link doesn’t work">
        <p role="alert">{problem ?? 'It was already used, or it has run out. Ask the admin for a new one.'}</p>
      </Page>
    );
  return (
    <Page title={`Hi, ${link.data.username}`}>
      <p className="text-soft">This link signs you in on this device. It works once.</p>
      <Send disabled={signIn.isPending} type="button" onClick={() => signIn.mutate()}>
        Sign in as {link.data.username}
      </Send>
    </Page>
  );
}

function First() {
  return (
    <Page title="Set up Sang">
      <p className="text-soft">Nobody has an account here yet. The first one is the admin’s.</p>
      <NewAccount needsSetupCode />
    </Page>
  );
}
