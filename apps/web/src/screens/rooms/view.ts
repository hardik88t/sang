import type { RoomCard, Visibility } from '@sang/protocol';
import { t } from '@sang/words';
import { LEVEL, type RoomView } from '@/ui';

/** The room this page is in, and who is there at this moment. */
export interface Inside {
  id: string;
  people: readonly string[];
}

/** The lists come a few seconds late. Of the room this page is in, it knows more itself. */
export const known = <R extends RoomCard>(room: R, inside: Inside | null): R & { inside?: boolean } =>
  room.id === inside?.id ? { ...room, inside: true, people: [...new Set(inside.people)] } : room;

/** A room from the server as the cards and rows draw it, seen by `me`. */
export function roomView(room: RoomCard & { inside?: boolean }, me: string): RoomView {
  return {
    id: room.id,
    name: room.name,
    href: `/r/${room.id}`,
    here: room.people.filter((name) => name !== me),
    ...(room.inside && { inside: true }),
    film:
      room.film && room.people.length
        ? { title: room.film.title, poster: room.film.thumb, playing: room.film.playing }
        : null,
    last: room.film?.title ?? null,
    facts: [
      t(LEVEL[room.visibility satisfies Visibility].label),
      ...(room.maxPeople ? [t('Up to {n}', { n: room.maxPeople })] : []),
      ...(room.owner ? [t('by {owner}', { owner: room.owner })] : []),
    ],
  };
}

/** Busiest first, then the last used. */
export const byLife = (a: RoomCard, b: RoomCard): number => b.people.length - a.people.length || b.usedAt - a.usedAt;
