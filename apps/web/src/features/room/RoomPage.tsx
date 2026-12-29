import { CLOSE } from '@sang/protocol';
import { useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { enterRoom } from '@/app/enterRoom.ts';
import { currentRoom, leaveRoom, type RoomSession } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { ButtonLink } from '@/ui';

export function RoomPage() {
  const { id } = useParams({ from: '/inside/r/$id' });
  const session = useStore(currentRoom);
  useEffect(() => {
    enterRoom(id);
  }, [id]);
  return session?.id === id ? <Room session={session} /> : null;
}

const ENDED: Record<number, string> = {
  [CLOSE.left]: 'You left the room',
  [CLOSE.replaced]: 'This room is open in another tab or window',
  [CLOSE.removed]: 'You were removed from this room',
  [CLOSE.signedOut]: 'You are signed out',
  [CLOSE.gone]: 'This room is no more',
  [CLOSE.full]: 'This room is full',
};

function Room({ session: { client } }: { session: RoomSession }) {
  const status = useStore(client.status);
  const people = useStore(client.people);
  const room = useStore(client.room);
  const me = useStore(client.me);
  return (
    <main className="grid min-h-dvh content-start gap-4 p-4">
      <header className="flex min-h-11 items-center gap-3">
        <h1 className="grow font-voice text-title">{room?.name ?? 'Going in…'}</h1>
        <ButtonLink href="/" onClick={leaveRoom}>
          Leave
        </ButtonLink>
      </header>
      <p aria-live="polite" className="text-muted">
        {status.is === 'lost' && 'Connection lost. Coming back…'}
        {status.is === 'ended' && (ENDED[status.code] ?? 'The room closed')}
      </p>
      <ul aria-label="People here">
        {people.map((person) => (
          <li key={person.id}>
            {person.name}
            {person.id === me && ' (you)'}
            <span className="text-muted"> {person.away ? 'connection lost' : person.device}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
