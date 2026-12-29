import { Link, Outlet } from '@tanstack/react-router';

// Owner: the design thread.
export function Shell() {
  return (
    <div className="mx-auto min-h-dvh max-w-3xl p-4">
      <header className="flex min-h-11 items-center">
        <Link className="flex min-h-11 items-center font-semibold text-lg" to="/">
          Sang
        </Link>
      </header>
      <Outlet />
    </div>
  );
}
