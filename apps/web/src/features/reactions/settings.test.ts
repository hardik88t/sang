import { DEFAULT_EMOJIS } from '@sang/moments/emojis';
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
    size: 'md',
    opacity: 'medium',
    place: { side: 'right' },
    bar: true,
  });
});

it('holds as many as you like, each once, and keeps them [Q-373]', async () => {
  expect((await opened({ emojis: ['🔥', '🍿', '🔥'] })).get().emojis).toEqual(['🔥', '🍿']);
  const long = ['🐐', ...DEFAULT_EMOJIS];
  (await opened()).set({ emojis: long, opacity: 'solid' });
  vi.resetModules();
  expect((await opened()).get()).toMatchObject({ emojis: long, opacity: 'solid' });
});

it('goes back to Sang’s own when what was kept isn’t emojis, or is nothing [Q-374]', async () => {
  for (const was of [{ emojis: ['🔥', 'x'] }, { emojis: [] }, { emojis: '🔥' }, [], 'not even JSON']) {
    vi.resetModules();
    expect((await opened(was)).get().emojis, JSON.stringify(was)).toEqual(DEFAULT_EMOJIS);
  }
});
