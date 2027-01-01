import type { Person } from '@sang/protocol';
import { expect, test } from 'vitest';
import { peopleHere } from './people.ts';
import { reasonsOf, withFilm } from './signs.ts';

const person = (id: string, name: string, more: Partial<Person> = {}): Person => ({
  id,
  account: name.toLowerCase(),
  name,
  device: 'Test',
  companion: false,
  away: false,
  ...more,
});
const seat = (id: string, mic: boolean) => ({ id, n: 1, mic, cam: false });

test('two devices of one person are one person, and you come first', () => {
  const list = peopleHere([person('1', 'ravi'), person('2', 'asha'), person('3', 'asha')], 'asha', 'ravi');
  expect(list.map((p) => [p.name, p.me, p.twoDevices, p.owner])).toEqual([
    ['asha', true, true, false],
    ['ravi', false, false, true],
  ]);
});

test('someone is away only when none of their devices is here', () => {
  const gone = { away: true };
  expect(peopleHere([person('1', 'asha', gone), person('2', 'asha')], '', null)[0]).toMatchObject({
    away: false,
    twoDevices: false,
  });
  expect(peopleHere([person('1', 'asha', gone), person('2', 'asha', gone)], '', null)[0]?.away).toBe(true);
});

test('who is in the call on any of their devices, and who can’t be heard there', () => {
  const people = [person('1', 'asha'), person('2', 'asha'), person('3', 'ravi'), person('4', 'mira')];
  const list = peopleHere(people, '', null, [seat('2', true), seat('3', false)]);
  expect(list.map((p) => [p.name, p.inCall, p.inCall && p.muted])).toEqual([
    ['asha', true, false],
    ['ravi', true, true],
    ['mira', false, false],
  ]);
});

test('how the film goes with each of them, with what explains a pause first', () => {
  const people = [person('1', 'asha'), person('2', 'ravi'), person('3', 'ravi'), person('4', 'mira', { away: true })];
  const list = withFilm(
    peopleHere(people, '', null),
    people,
    {
      1: { turn: 3, pct: 64 },
      2: { turn: 3, pct: 100 },
      3: { turn: 3, pct: 12, slow: 'load', out: true, weak: true },
      4: { turn: 3, weak: true },
    },
    3,
  );
  expect(list.map((p) => [p.name, p.pct, p.film])).toEqual([
    ['asha', 64, []],
    ['ravi', 12, ['weak', 'out', 'load']],
    ['mira', undefined, undefined],
  ]);
});

test('what was said about the film before counts no more, but the internet does', () => {
  const people = [person('1', 'asha')];
  const said = { 1: { turn: 3, pct: 64, slow: 'load', weak: true } } as const;
  expect(withFilm(peopleHere(people, '', null), people, said, 4)[0]).toMatchObject({ pct: null, film: ['weak'] });
});

test('why the room waits is said only when it is known', () => {
  const doings = {
    a: { turn: 1, weak: true, out: true },
    b: { turn: 1, out: true },
    c: { turn: 1, slow: 'load' },
  } as const;
  expect(reasonsOf(doings)).toEqual({ a: 'weak internet', b: 'away from Sang' });
});
