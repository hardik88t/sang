import type { Person } from '@sang/protocol';
import { expect, test } from 'vitest';
import { peopleHere } from './people.ts';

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
