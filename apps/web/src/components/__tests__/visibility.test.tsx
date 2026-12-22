// The pages with who-can-see-it on them, rendered once from what the hosted
// Sang (or the PC's) would have answered: each control shows only where it works.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { LibrariesResponseSchema, RoomsResponseSchema } from '@sang/core';
import { LEVELS, VisibilityPicker } from '../Visibility';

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
    expect(html).toContain('Only you can open it.');
  });

  it('on the Libraries page: a control on your own, whose it is on other people’s', async () => {
    const html = await page('/libraries', true, {
      canManage: true,
      libraries: [
        { id: 'a', name: 'Family', mine: true, owned: true, visibility: 'private', share: 'k', items: [] },
        { id: 'b', name: 'Bens', mine: false, owned: false, by: 'ben', visibility: 'unlisted', share: 'k2', items: [] },
      ],
      media: [item('Goa', { visibility: 'public', owned: true, share: 'k3' })],
      shared: [item('Trailer', { visibility: 'unlisted', owned: false, by: 'ben' })],
    });
    expect(html).toContain('Who can see Family');
    expect(html).not.toContain('Who can see Bens');
    expect(html).toMatch(/by (<!-- -->)?ben/);
    expect(html).toContain('Take off my list');
    expect(html).toContain('Public: who can see Goa');
    expect(html).toContain('Shared media');
    expect(html).toContain('Take Trailer off my list');
  });

  it('on the PC’s Sang, which has no accounts, shows none of it', async () => {
    const html = await page('/libraries', false, { canManage: true, libraries: [{ id: 'a', name: 'Films', items: [] }] });
    expect(html).toContain('Films');
    for (const word of ['Who can see', 'Private', 'Unlisted', 'Shared media']) expect(html).not.toContain(word);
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
