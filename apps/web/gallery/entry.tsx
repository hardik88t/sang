import { DeadLink, Join, SignIn, SignInLink } from '@/screens/entry/Entry.tsx';
import { ME, ROOMS } from './data.ts';
import { person } from './long.ts';

const nope = () => {};

export function EntryScreen({ path, query }: { path: string; query: URLSearchParams }) {
  const room = { ...(ROOMS[0] as (typeof ROOMS)[number]) };
  if (path === '/signin')
    return <SignIn busy={false} signUps={false} error={query.get('error')} onSignUp={nope} onSignIn={nope} />;
  if (path === '/invite/room') return <Join from={person('mira')} room={room} busy={false} onJoin={nope} />;
  if (path === '/invite/used') return <DeadLink why="used" onSignIn={nope} />;
  if (path === '/invite/plain')
    return (
      <Join
        from={ME}
        busy={false}
        error={{ on: 'name', text: 'Someone here is called that already. Try another.' }}
        onJoin={nope}
      />
    );
  return <SignInLink name={person('leo')} current={ME} busy={false} onUse={nope} onStay={nope} />;
}
