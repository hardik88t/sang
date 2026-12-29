import { RoomRulesOwn, routes } from '@sang/protocol';
import { expect, it } from 'vitest';
import * as z from 'zod/mini';
import { roomRules } from '../src/rules.ts';

const site = { calls: true, chat: true, callMax: 6, maxPeople: 10 };

it('a room can only narrow what the site allows [Q-123]', () => {
  expect(roomRules(site, {}, null)).toEqual(site);
  expect(roomRules(site, { calls: false, callMax: 4 }, 3)).toEqual({ ...site, calls: false, callMax: 4, maxPeople: 3 });
  expect(roomRules(site, { callMax: 8 }, 50)).toEqual(site);
  const closed = { ...site, calls: false, chat: false };
  expect(roomRules(closed, { calls: true, chat: true }, null)).toEqual(closed);
});

it('rules are taken only as what they are [Q-121]', () => {
  const reads = (own: unknown) => z.safeParse(RoomRulesOwn, own).success;
  expect(reads({ calls: false, chat: true, callMax: 2 })).toBe(true);
  for (const bad of [{ calls: 'no' }, { chat: 0 }, { callMax: '4' }, { callMax: 1 }, { callMax: 9 }, { callMax: 2.5 }])
    expect([bad, reads(bad)]).toEqual([bad, false]);
});

it('a limit is a whole number from 2, or none [Q-128]', () => {
  const takes = (maxPeople: unknown) => z.safeParse(routes.rooms.create.in, { name: 'Film night', maxPeople }).success;
  expect([2, 7, null, undefined].map(takes)).toEqual([true, true, true, true]);
  expect([1, 0, -3, 2.5, '4', Number.NaN].map(takes)).toEqual([false, false, false, false, false, false]);
});
