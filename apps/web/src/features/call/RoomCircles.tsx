import type { CallSession } from '@sang/call/web';
import type { RoomClient } from '@sang/room-client';
import { useStore } from '@/app/useStore.ts';
import { Circles } from './Circles.tsx';

/**
 * The room's call, over the film. Place it outside the player's own element: a press on a circle is
 * then never a press on the film. `player`: the box the film is in, null while it isn't on the page.
 */
export function RoomCircles({
  room,
  call,
  player,
  mini,
}: {
  room: RoomClient;
  call: CallSession;
  player: HTMLElement | null;
  /** The film is in the mini player. */
  mini: boolean;
}) {
  const people = useStore(room.people);
  const me = useStore(room.me);
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? '';
  return <Circles call={call} me={nameOf(me)} nameOf={nameOf} player={player} mini={mini} />;
}
