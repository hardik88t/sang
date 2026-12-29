import type { RoomCard } from '@sang/protocol';
import { expect, it } from 'vitest';
import { known, roomView } from '../src/screens/rooms/view.ts';
import { happening } from '../src/ui/words.ts';

const room: RoomCard = {
  id: 'friday',
  name: 'Friday night',
  visibility: 'private',
  owner: null,
  kept: true,
  maxPeople: null,
  people: [],
  film: null,
  usedAt: 0,
};
const seen = (...inside: Parameters<typeof known>[1][]) => {
  const view = roomView(known(room, inside[0] ?? null), 'asha');
  return { here: view.here, says: happening(view) };
};

it('knows of the room this page is in who is there, before the list does', () => {
  expect(seen(null)).toEqual({ here: [], says: 'Nobody here yet' });
  expect(seen({ id: 'friday', people: ['asha'] })).toEqual({ here: [], says: 'Only you here' });
  // Mira is there with a phone and a laptop: one person.
  expect(seen({ id: 'friday', people: ['asha', 'mira', 'mira'] })).toEqual({
    here: ['mira'],
    says: 'Choosing what to watch',
  });
  expect(seen({ id: 'another', people: ['asha', 'mira'] }).here).toEqual([]);
});
