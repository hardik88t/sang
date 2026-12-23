import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import filmstore from '../../../public/filmstore.js?raw';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 30);

// Just enough of Cache Storage and Web Locks for filmstore.js.
class FakeCache {
  kept = new Map<string, Response>();
  key = (k: string | { url: string }) => new URL(typeof k === 'string' ? k : k.url, 'https://sang.test').pathname;
  match = async (k: string) => this.kept.get(this.key(k))?.clone();
  put = async (k: string, r: Response) => { this.kept.set(this.key(k), r); };
  delete = async (k: string | { url: string }) => this.kept.delete(this.key(k));
  keys = async () => [...this.kept.keys()].map((k) => ({ url: `https://sang.test${k}` }));
}
let films: Map<string, FakeCache>;
let held: Set<string>;
let stored: Map<string, string>;
let prepared: { key: string; title: string; size: number; at: number; kept: boolean }[];
const queue = new Map<string, unknown>();
vi.mock('../downloads', () => ({ getDownloads: () => ({ items: queue }) }));
vi.mock('../prefs', () => ({ deviceSaveData: () => false }));
vi.mock('../prepare', () => ({
  listPreparedFilms: async () => prepared,
  deletePreparedFilm: async (key: string) => { prepared = prepared.filter((p) => p.key !== key); },
  keepPreparedFilm: (key: string) => { prepared = prepared.map((p) => (p.key === key ? { ...p, kept: true } : p)); },
  getPreparedFilm: async () => null,
}));

let tidy: typeof import('../tidy');
let saver: typeof import('../saver');
const F = () => window.SangFilms!;
const film = async (name: string, daysAgo: number, { kept = false } = {}) => {
  const path = `/media/${name}.mp4`;
  const cache = await caches.open(F().cacheName(path));
  await F().writeMeta(cache, { size: 3, etag: 'a', type: 'video/mp4', used: NOW - daysAgo * DAY, info: { movie: `${name}.mp4`, title: name } } as never);
  await F().putChunk(cache, 0, new Blob(['abc']));
  if (kept) await F().keep(path);
  return path;
};
const left = () => [...films.keys()].map((k) => k.replace(/^sang-film:\/media\/|\.mp4$/g, '')).sort().join(' ');

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  films = new Map(); held = new Set(); stored = new Map(); prepared = []; queue.clear();
  stored.set('sang-tidy-since', String(NOW - 30 * DAY));
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('location', { href: 'https://sang.test/', origin: 'https://sang.test', hostname: 'sang.test' });
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
  vi.stubGlobal('caches', {
    open: async (k: string) => films.get(k) || films.set(k, new FakeCache()).get(k),
    keys: async () => [...films.keys()], delete: async (k: string) => films.delete(k), has: async (k: string) => films.has(k),
  });
  vi.stubGlobal('navigator', {
    locks: {
      request: async (name: string, opts: unknown, fn?: (l: unknown) => unknown) => {
        const run = (fn || opts) as (l: unknown) => unknown;
        if ((opts as { mode?: string }).mode === 'shared') { held.add(name); await run({}); held.delete(name); return undefined; }
        return run((opts as { ifAvailable?: boolean }).ifAvailable && held.has(name) ? null : {});
      },
    },
  });
  new Function(filmstore)();
  tidy = await import('../tidy');
  saver = await import('../saver');
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the 7-day cleanup', () => {
  it('deletes only what nobody watched for 7 days', async () => {
    await film('old', 8);
    await film('new', 6);
    expect(await tidy.tidyDownloads()).toBe(1);
    expect(left()).toBe('new');
  });

  it('never deletes a film downloaded by hand, also after the film’s file changed', async () => {
    const path = await film('mine', 400, { kept: true });
    await film('sangs', 400);
    await tidy.tidyDownloads();
    expect(left()).toBe('mine');
    const cache = await caches.open(F().cacheName(path));
    await F().adopt(cache, { size: 5, etag: 'b', type: 'video/mp4' });
    expect(await F().count(cache)).toBe(0);
    expect(await F().isKept(cache)).toBe(true);
  });

  it('gives films from before it a week from its first run', async () => {
    stored.clear();
    await film('ancient', 400);
    expect(await tidy.tidyDownloads()).toBe(0);
    vi.setSystemTime(NOW + 6.9 * DAY);
    expect(await tidy.tidyDownloads()).toBe(0);
    vi.setSystemTime(NOW + 7.1 * DAY);
    expect(await tidy.tidyDownloads()).toBe(1);
  });

  it('deletes nothing where it can’t keep when it first ran', async () => {
    stored.clear();
    await film('ancient', 400);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); } });
    expect(await tidy.tidyDownloads()).toBe(0);
    expect(left()).toBe('ancient');
  });

  it('leaves a film that’s playing or being saved, in any tab', async () => {
    const path = await film('playing', 8);
    const stop = saver.holdFilm(path);
    expect(await tidy.tidyDownloads()).toBe(0);
    stop();
    await new Promise((r) => setTimeout(r));
    expect(await tidy.tidyDownloads()).toBe(1);
  });

  it('counts a film opened in the offline player as watched', async () => {
    const path = await film('again', 8);
    saver.watchFilm(path)();
    await new Promise((r) => setTimeout(r));
    expect(await tidy.tidyDownloads()).toBe(0);
  });

  it('leaves one waiting or paused in the download queue', async () => {
    await film('paused', 8);
    queue.set('paused.mp4', { state: 'paused', movie: 'paused.mp4', job: {} });
    expect(await tidy.tidyDownloads()).toBe(0);
  });

  it('treats converted films the same, and Keep keeps them', async () => {
    prepared = [{ key: 'drive:a', title: 'A', size: 1, at: NOW - 8 * DAY, kept: false }, { key: 'drive:b', title: 'B', size: 1, at: NOW - 8 * DAY, kept: false }];
    await saver.keepFilm((await saver.listSavedFilms()).find((f) => f.path === 'drive:b')!);
    expect(await tidy.tidyDownloads()).toBe(1);
    expect(prepared.map((p) => p.key)).toEqual(['drive:b']);
  });
});

describe('room for a film', () => {
  const free = async (quota: number | undefined, usage: number | undefined, film: number) => {
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota, usage }) } });
    return saver.hasRoomFor(film);
  };
  const GB = 1024 ** 3;
  it('says no only when the browser says there isn’t enough', async () => {
    expect(await free(10 * GB, 7 * GB, 2 * GB)).toBe(true);
    expect(await free(10 * GB, 8.5 * GB, 2 * GB)).toBe(false);
    expect(await free(undefined, undefined, 2 * GB)).toBe(true);
    vi.stubGlobal('navigator', {});
    expect(await saver.hasRoomFor(2 * GB)).toBe(true);
  });
});
