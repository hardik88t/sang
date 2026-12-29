import { Link } from '@tanstack/react-router';

export function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-semibold text-xl">There is nothing here</h1>
      <p className="text-soft">The link may be old, or it isn’t shared with you.</p>
      <Link className="grid min-h-11 place-content-center underline" to="/">
        Go home
      </Link>
    </main>
  );
}
