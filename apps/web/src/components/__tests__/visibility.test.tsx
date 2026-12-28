// The pages with who-can-see-it on them, rendered once from what the hosted
// Sang (or the PC's) would have answered: each control shows only where it works.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { LibrariesResponseSchema, RoomsResponseSchema } from '@sang/core';
import { LEVELS, VisibilityPicker } from '../Visibility';
import { levelOf } from '../library/items';

beforeAll(() => {
  const store = new Map<string, string>();
  const media = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    location: { origin: 'https://sang.example' },
    matchMedia: media,
  });
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

const item = (name: string, extra = {}) => ({ key: name, mediaId: name, type: 'link', id: `https://x.example/${name}.mp4`, name, ...extra });

async function page(path: string, hosted: boolean, libraries: unknown, rooms: unknown[] = []) {
  const { router } = await import('../../router');
  const qc = new QueryClient();
  qc.setQueryData(['me'], hosted ? { hosted: true, user: { name: 'asha', admin: false } } : { hosted: false, user: null });
  qc.setQueryData(['libraries'], LibrariesResponseSchema.parse(libraries));
  qc.setQueryData(['movies'], { libraries: [], movies: [], recent: [] });
  qc.setQueryData(['rooms'], RoomsResponseSchema.parse({ rooms }).rooms);
  router.update({ history: createMemoryHistory({ initialEntries: [path] }) } as never);
  await router.load();
  // Only while rendering: what's imported above must still see there's no real page here.
  Object.assign(globalThis, { window: globalThis, document: { referrer: '' } });
  try {
    return renderToString(<QueryClientProvider client={qc}><RouterProvider router={router} /></QueryClientProvider>);
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
  }
}

describe('who can see it', () => {
  it('offers the three levels, marks the one in force, and says what each means', () => {
    const html = renderToString(<VisibilityPicker kind="room" value="unlisted" onChange={() => {}} />);
    expect(LEVELS).toEqual(['private', 'unlisted', 'public']);
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    expect(html.match(/aria-checked="true"[^>]*>.*?<b[^>]*>(\w+)/)?.[1]).toBe('Unlisted');
    expect(html).toContain('Only you, and anyone you add by username.');
  });

  const hosted = {
    canManage: true,
    libraries: [
      { id: 'a', name: 'Family', mine: true, owned: true, visibility: 'private', share: 'k', items: [item('Goa'), item('Diu')] },
      { id: 'b', name: 'Bens', mine: false, owned: false, by: 'ben', visibility: 'unlisted', share: 'k2', items: [item('Trek')] },
    ],
    media: [item('Goa', { owned: true, visibility: 'private', lists: ['a'] }), item('Kutch', { visibility: 'public', owned: true, share: 'k3', lists: [] })],
    shared: [item('Trailer', { visibility: 'unlisted', owned: false, by: 'ben' })],
  };

  it('in the Library: each playlist says its level and whose it is, each video its playlist or its level', async () => {
    const html = await page('/library', true, hosted);
    expect(html).toContain('href="/playlist/a"');
    expect(html).toContain('href="/video/Kutch"');
    expect(html).toContain('aria-label="Details for Kutch"');
    expect(html).toMatch(/Unlisted(<!-- -->)? · by ben/);
    expect(html).toMatch(/In (<!-- -->)?Family/);
    expect(html).toContain('More for Kutch');
    expect(html).toContain('Shared with you');
    expect(html).toMatch(/Video link(<!-- -->)? · by ben/);
    expect(await page('/libraries', true, hosted)).toContain('More for Kutch');   // its old address
  });

  it('a video is as open as the most open of your playlists it’s in; in none, its own level', () => {
    const lists = LibrariesResponseSchema.parse({ libraries: [
      { id: 'a', name: 'A', owned: true, visibility: 'private' },
      { id: 'b', name: 'B', owned: true, visibility: 'unlisted' },
      { id: 'c', name: 'Bens', owned: false, visibility: 'public' },
    ] }).libraries;
    const of = (ids: string[], visibility?: 'private' | 'public') => levelOf({ ...item('x'), lists: ids, visibility } as never, lists);
    expect(of(['a', 'b'], 'private')).toBe('unlisted');
    expect(of(['a'])).toBe('private');
    expect(of([], 'public')).toBe('public');
    expect(of(['c'], 'private')).toBe('private');
  });

  it('on a playlist: a control on your own, none on other people’s', async () => {
    const own = await page('/playlist/a', true, hosted);
    expect(own).toContain('Who can see Family');
    expect(own).toContain('Play all');
    expect(own).toContain('Move Diu');
    const bens = await page('/playlist/b', true, hosted);
    expect(bens).toMatch(/by (<!-- -->)?ben/);
    expect(bens).toContain('Trek');
    for (const word of ['Who can see', 'Add videos', 'Move Trek']) expect(bens).not.toContain(word);
    expect(await page('/playlist/nope', true, hosted)).toContain('There’s no playlist here');
  });

  it('on the PC’s Sang, which has no accounts, shows none of it', async () => {
    const pc = { canManage: true, libraries: [{ id: 'a', name: 'Films', items: [item('Goa')] }] };
    const html = (await page('/library', false, pc)) + (await page('/playlist/a', false, pc));
    expect(html).toContain('Films');
    expect(html).not.toContain('Who can see it');
    for (const word of ['Who can see', 'Private', 'Unlisted', 'Shared with you']) expect(html).not.toContain(word);
  });

  it('on Home: each room says its level, and whose it is', async () => {
    const html = await page('/', true, { canManage: true }, [
      { id: 'r1', name: 'Film club', visibility: 'unlisted', mine: true },
      { id: 'r2', name: 'Open house', visibility: 'public', mine: false, joined: false, by: 'ben' },
    ]);
    expect(html).toContain('title="Unlisted"');
    expect(html).toContain('title="Public · by ben"');
  });
});
