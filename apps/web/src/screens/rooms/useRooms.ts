import type { Person } from '@sang/protocol';
import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useMemo } from 'react';
import { roomsQuery } from '@/app/queries.ts';
import { currentRoom } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import type { RoomView } from '@/ui';
import { byLife, type Inside, known, roomView } from './view.ts';

const NOBODY: readonly Person[] = [];
const NOWHERE = { get: () => NOBODY, subscribe: () => () => undefined };

/** The room this page is in, in full or small in a corner. Null until the room has let it in. */
export function useInside(): Inside | null {
  const session = useStore(currentRoom);
  const people = useStore(session?.client.people ?? NOWHERE);
  return useMemo(
    () => (session && people.length ? { id: session.id, people: people.map((person) => person.name) } : null),
    [session, people],
  );
}

/** The rooms someone sees, busiest first. */
export function useRooms(): UseQueryResult<RoomView[]> {
  const { viewer } = useRouteContext({ from: '/inside' });
  const inside = useInside();
  return useQuery({
    ...roomsQuery,
    select: ({ rooms }) =>
      rooms
        .map((room) => known(room, inside))
        .toSorted(byLife)
        .map((room) => roomView(room, viewer.username)),
  });
}
