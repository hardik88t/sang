import type { RoomCard } from '@sang/protocol';
import { expect, it } from 'vitest';
import { suggestName } from '../src/screens/rooms/names.ts';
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

it('a new room gets a name unlike those that are there', () => {
  const taken: string[] = [];
  // Ten rooms, one after the other, wherever the dice fall: no word comes twice.
  for (let i = 0; i < 10; i++) taken.push(suggestName(taken, () => (i * 0.37) % 1));
  const words = taken.flatMap((name) => name.toLowerCase().split(' '));
  expect(new Set(words).size).toBe(words.length);
  // With every word used there is still a name nobody has.
  const all = new Set<string>();
  for (let at = 0; at < 1; at += 0.0005) all.add(suggestName([], () => at));
  expect(all.size).toBeGreaterThan(400);
  expect([...all].every((name) => name.length <= 40)).toBe(true);
  const [last, ...others] = all;
  expect(suggestName(others)).toBe(last);
});
