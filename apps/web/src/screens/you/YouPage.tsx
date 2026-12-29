import { useRouteContext } from '@tanstack/react-router';
import { say } from '@/ui';
import { You } from './You.tsx';

// Signing out comes with the sign-in thread's routes, the numbers with the library's downloads.
export function YouPage() {
  const { viewer, me } = useRouteContext({ from: '/inside' });
  return (
    <You
      me={{ name: viewer.username, admin: viewer.role === 'admin' }}
      downloads={{ videos: 0, bytes: 0, running: 0 }}
      version={me.version}
      leaving="no"
      onSignOut={() => say('Signing out isn’t here yet')}
    />
  );
}
