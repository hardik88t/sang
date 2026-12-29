import { useRouter, useSearch } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { forgetEverything } from '../../app/queries.ts';

// Owner: the sign-in thread. This one works only where DEV_SIGN_IN is on: a developer's machine and tests.
export function SignInPage() {
  const { to } = useSearch({ from: '/signin' });
  const router = useRouter();
  const [problem, setProblem] = useState('');
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const username = new FormData(event.currentTarget).get('username');
    const answer = await fetch('/api/dev/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username }),
    });
    if (!answer.ok) return setProblem('Signing in isn’t here yet');
    forgetEverything();
    router.history.push(to ?? '/');
  };
  return (
    <main className="grid min-h-dvh place-content-center p-6">
      <form className="grid w-72 gap-3" onSubmit={send}>
        <h1 className="font-semibold text-2xl">Sang</h1>
        <label className="grid gap-1">
          Username
          <input
            autoCapitalize="none"
            autoComplete="username"
            className="min-h-11 rounded-lg border border-line bg-raised px-3"
            name="username"
            required
          />
        </label>
        <button className="min-h-11 cursor-pointer rounded-lg bg-accent text-on-accent" type="submit">
          Sign in
        </button>
        <p role="alert">{problem}</p>
      </form>
    </main>
  );
}
