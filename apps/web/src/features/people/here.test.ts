import type { Person } from '@sang/protocol';
import { expect, test } from 'vitest';
import { here } from './here.ts';

const person = (id: string, name: string, more: Partial<Person> = {}): Person => ({
  id,
  account: name.toLowerCase(),
  name,
  device: 'Test',
  companion: false,
  away: false,
  ...more,
});
const nobody = new Set<string>();

test('two devices of one person are one person', () => {
  const list = here([person('1', 'Asha'), person('2', 'Ravi'), person('3', 'Asha', { companion: true })], '3', nobody);
  expect(list.map((p) => [p.name, p.you, p.devices])).toEqual([
    ['Asha', true, 2],
    ['Ravi', false, 1],
  ]);
});

test('someone is away only when none of their devices is here', () => {
  const gone = { away: true };
  expect(here([person('1', 'Asha', gone), person('2', 'Asha')], null, nobody)[0]).toMatchObject({
    away: false,
    devices: 1,
  });
  expect(here([person('1', 'Asha', gone), person('2', 'Asha', gone)], null, nobody)[0]).toMatchObject({ away: true });
});

test('the film waits for a person when it waits for one of their devices', () => {
  const people = [person('1', 'Asha'), person('2', 'Asha'), person('3', 'Ravi')];
  expect(here(people, '3', new Set(['2'])).map((p) => p.loading)).toEqual([true, false]);
});
