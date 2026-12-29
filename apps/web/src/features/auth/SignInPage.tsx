import { useRouter, useSearch } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { forgetEverything } from '@/app/queries.ts';
import { Button, Field } from '@/ui';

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
      <form className="grid w-72 gap-4" onSubmit={send}>
        <h1 className="font-voice text-display">Sign in to Sang</h1>
        <Field
          label="Username"
          name="username"
          autoCapitalize="none"
          autoComplete="username"
          required
          error={problem}
        />
        <Button look="main" type="submit" wide>
          Sign in
        </Button>
      </form>
    </main>
  );
}
