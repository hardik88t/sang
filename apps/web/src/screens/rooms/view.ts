import type { RoomCard, Visibility } from '@sang/protocol';
import { LEVEL, type RoomView } from '@/ui';

/** A room from the server as the cards and rows draw it, seen by `me`. */
export function roomView(room: RoomCard, me: string): RoomView {
  return {
    id: room.id,
    name: room.name,
    href: `/r/${room.id}`,
    here: room.people.filter((name) => name !== me),
    film:
      room.film && room.people.length
        ? { title: room.film.title, poster: room.film.thumb, playing: room.film.playing }
        : null,
    last: room.film?.title ?? null,
    facts: [
      LEVEL[room.visibility satisfies Visibility].label,
      ...(room.maxPeople ? [`Up to ${room.maxPeople}`] : []),
      ...(room.owner ? [`by ${room.owner}`] : []),
    ],
  };
}

/** Busiest first, then the last used. */
export const byLife = (a: RoomCard, b: RoomCard): number => b.people.length - a.people.length || b.usedAt - a.usedAt;
