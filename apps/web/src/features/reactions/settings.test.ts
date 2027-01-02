import { ADDED_LATER, DEFAULT_EMOJIS, EMOJI_CHOICES } from '@sang/moments/emojis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let stored: Record<string, string>;
beforeEach(() => {
  vi.resetModules();
  stored = {};
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => {
      stored[key] = value;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

/** As a page finds them that opens with this on the device. */
async function opened(was?: unknown) {
  if (was !== undefined) stored['sang-reactions'] = typeof was === 'string' ? was : JSON.stringify(was);
  return (await import('./settings.ts')).reactionSettings;
}

it('a bar is of middling size and see-through until someone says otherwise [Q-371]', async () => {
  expect((await opened()).get()).toEqual({
    emojis: DEFAULT_EMOJIS,
    list: [...new Set([...DEFAULT_EMOJIS, ...EMOJI_CHOICES])],
    had: ADDED_LATER.length,
    size: 'md',
    opacity: 'medium',
    place: { side: 'right' },
    bar: true,
  });
});

it('holds as many as you like, each once, and keeps them [Q-373]', async () => {
  expect((await opened({ emojis: ['🔥', '🍿', '🔥'] })).get().emojis).toEqual(['🔥', '🍿']);
  const long = ['🐐', ...DEFAULT_EMOJIS];
  (await opened()).set({ emojis: long, list: long, opacity: 'solid' });
  vi.resetModules();
  expect((await opened()).get()).toMatchObject({ emojis: long, opacity: 'solid' });
});

it('a bar from before there was one list stands first in it, and then the list decides the order', async () => {
  const before = (await opened({ emojis: ['🔥', '🐐'] })).get();
  expect(before.emojis).toEqual(['🔥', '🐐']);
  expect(before.list.slice(0, 2)).toEqual(['🔥', '🐐']);
  expect(new Set(before.list)).toEqual(new Set(['🐐', ...EMOJI_CHOICES]));
  vi.resetModules();
  // One that was taken out of the list stays out.
  const now = (await opened({ emojis: ['🔥', '😂'], list: ['😂', '🐐', '🔥'], had: ADDED_LATER.length })).get();
  expect([now.emojis, now.list]).toEqual([
    ['😂', '🔥'],
    ['😂', '🐐', '🔥'],
  ]);
  vi.resetModules();
  // Both can't be right: what is on the bar is.
  expect((await opened({ emojis: ['🔥'], list: ['😂'] })).get().list.slice(0, 2)).toEqual(['🔥', '😂']);
});

it('new emojis come once to the end of a list from before them, off the bar, and stay out when taken out', async () => {
  const old = (await opened({ emojis: ['🔥'], list: ['🔥', '🐐'] })).get();
  expect([old.emojis, old.list]).toEqual([['🔥'], ['🔥', '🐐', ...ADDED_LATER.flat()]]);
  vi.resetModules();
  const out = await opened({ emojis: ['🔥'], list: ['🔥', '🐐'] });
  out.set({ list: ['🔥', '🐐', '🌧️'] });
  vi.resetModules();
  expect((await opened()).get().list).toEqual(['🔥', '🐐', '🌧️']);
});

it('goes back to Sang’s own when what was kept isn’t emojis, or is nothing [Q-374]', async () => {
  for (const was of [{ emojis: ['🔥', 'x'] }, { emojis: [] }, { emojis: '🔥' }, [], 'not even JSON']) {
    vi.resetModules();
    expect((await opened(was)).get().emojis, JSON.stringify(was)).toEqual(DEFAULT_EMOJIS);
  }
});
