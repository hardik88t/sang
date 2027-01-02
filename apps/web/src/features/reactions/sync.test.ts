import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }));

it('the first device that set its emojis up gives them to the account, and every other one takes them', async () => {
  const { next } = await import('./sync.ts');
  const { DEFAULTS } = await import('./settings.ts');
  const never = { of: 0, at: 0, was: null };
  const mine = { emojis: ['🔥'], list: ['🔥', '🐐'] };
  const had = 99; // nothing newer comes to these lists
  const account = { on: ['😂'], list: ['😂', '🦖'], had, at: 5 };
  expect(next(DEFAULTS, 7, null, never)).toBe(null); // nobody set anything up
  expect(next(mine, 7, null, never)).toBe('send');
  expect(next(DEFAULTS, 7, account, never)).toBe('take');
  // What this device had isn't lost: the setup offers it.
  expect(next(mine, 7, account, never)).toBe('take and remember');
  expect(next(mine, 7, account, { of: 8, at: 9, was: account })).toBe('take and remember');

  const was = { on: ['🔥'], list: ['🔥', '🐐'], had };
  const since = { of: 7, at: 5, was };
  expect(next(mine, 7, { ...was, at: 5 }, since)).toBe(null);
  expect(next(mine, 7, { ...account, at: 6 }, since)).toBe('take');
  // Changed here while there was no connection: the newest change counts.
  expect(next({ ...mine, list: ['🐐', '🔥'] }, 7, { ...account, at: 6 }, since)).toBe('send');
});
