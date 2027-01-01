import type { ComponentProps } from 'react';
import type { RoomSession } from '@/app/room.ts';
import { useSelect, useStore } from '@/app/useStore.ts';
import { PeopleHere } from '@/screens/room/PeopleHere.tsx';
import { withFilm } from './signs.ts';

/** The list of people, with how the film goes for each of them. */
export function PeoplePanel({
  session,
  people,
  onShare,
  menuOf,
}: ComponentProps<typeof PeopleHere> & { session: RoomSession; open?: boolean }) {
  const members = useStore(session.client.people);
  const doings = useStore(session.doing);
  const turn = useSelect(session.playback.player.room, (r) => r.view?.turn ?? 0);
  return <PeopleHere people={withFilm(people, members, doings, turn)} onShare={onShare} menuOf={menuOf} />;
}
