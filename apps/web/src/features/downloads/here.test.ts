import { expect, test } from 'vitest';
import { partHere } from './here.ts';

const film = { size: 1000, have: [[0, 400] as const, [500, 799] as const] };

test('how much of a film is here, until all of it is', () => {
  for (const state of ['saving', 'waiting', 'paused'] as const) expect(partHere({ ...film, state })).toBe(69);
  expect(partHere({ ...film, state: 'done', have: [[0, 1000]] })).toBeNull();
  expect(partHere({ ...film, state: 'part' })).toBeNull();
  expect(partHere({ ...film, state: 'saving', size: null })).toBeNull();
  expect(partHere(undefined)).toBeNull();
});
