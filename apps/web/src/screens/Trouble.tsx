import type { ErrorComponentProps } from '@tanstack/react-router';
import { useRouter } from '@tanstack/react-router';
import { ApiError } from '../app/api.ts';
import { NotFound } from './NotFound.tsx';

/** A page that couldn't be shown. An outage says so: it never looks like an empty page. */
export function Trouble({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  if (error instanceof ApiError && error.code === 'gone') return <NotFound />;
  const again = () => {
    reset();
    void router.invalidate();
  };
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-semibold text-xl">This page couldn’t be shown</h1>
      <p className="text-soft">{error instanceof ApiError ? error.message : 'Something went wrong in Sang'}</p>
      <button className="min-h-11 cursor-pointer underline" type="button" onClick={again}>
        Try again
      </button>
    </main>
  );
}
