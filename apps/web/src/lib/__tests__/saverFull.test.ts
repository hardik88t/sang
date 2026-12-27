import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import filmstore from '../../../public/filmstore.js?raw';

// A small in-memory Cache Storage, and a film served in ranges.
const store = new Map<string, Map<string, Response>>();
const fakeCaches = {
  async open(name: string) {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name)!;
    const k = (r: RequestInfo | URL) => new URL(String(r instanceof Request ? r.url : r), 'https://sang.test').pathname;
    return {
      put: async (r: RequestInfo | URL, res: Response) => { m.set(k(r), new Response(await res.clone().arrayBuffer(), { headers: res.headers })); },
      match: async (r: RequestInfo | URL) => m.get(k(r))?.clone(),
      keys: async () => [...m.keys()].map((p) => new Request(`https://sang.test${p}`)),
      delete: async (r: RequestInfo | URL) => m.delete(k(r)),
    };
  },
  async has(name: string) { return store.has(name); },
  async keys() { return [...store.keys()]; },
};

const CHUNK = 1024 * 1024;
const CHUNKS = 60;
const SIZE = CHUNKS * CHUNK;
let fetched: number[] = [];

beforeEach(async () => {
  store.clear();
  fetched = [];
  vi.resetModules();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('document', { documentElement: { classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, style: { setProperty() {} } }, addEventListener() {}, querySelector: () => null, createElement: () => ({ canPlayType: () => '' }) });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('caches', fakeCaches);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('location', new URL('https://sang.test/room'));
  vi.stubGlobal('navigator', { onLine: true, connection: { downlink: 50 }, storage: { estimate: async () => ({ quota: 1e12, usage: 0 }) } });
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    const from = Number(/bytes=(\d+)-/.exec((init?.headers as Record<string, string>).Range ?? '')?.[1]);
    fetched.push(from / CHUNK);
    let n = from / CHUNK;
    const body = new ReadableStream<Uint8Array>({
      async pull(c) {
        if (n >= CHUNKS) { c.close(); return; }
        await new Promise((r) => setTimeout(r, 1));
        c.enqueue(new Uint8Array(CHUNK));
        n++;
      },
    });
    return new Response(body, { status: 206, headers: { 'Content-Range': `bytes ${from}-${SIZE - 1}/${SIZE}` } });
  });
  // eslint-disable-next-line no-eval
  (0, eval)(filmstore);
});
afterEach(() => vi.unstubAllGlobals());

const wait = async (ok: () => boolean, ms = 8000) => { const t = Date.now(); while (!ok() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 20)); };

describe('the saver keeps the whole film coming', () => {
  it('saves all of it while the player sits near the start, however slowly it plays', async () => {
    const { createFilmSaver } = await import('../saver');
    let last: { state: string; pct: number; mode: string } | null = null;
    const s = createFilmSaver((st) => { last = st; });
    const src = 'https://sang.test/media/film.mp4';
    void s.start(src, { movie: 'film', title: 'Film' }, { size: SIZE, etag: 'e1', type: 'video/mp4' });
    for (let i = 0; i < 20; i++) { s.setProgress(i / 1000, SIZE); await new Promise((r) => setTimeout(r, 30)); }
    await wait(() => last?.state === 'saved');
    expect(last).toMatchObject({ state: 'saved', pct: 100, mode: 'full' });
    s.stop();
  });

  it('saves the whole film even when Data Saver is on', async () => {
    vi.stubGlobal('navigator', { onLine: true, connection: { saveData: true, downlink: 1 }, storage: { estimate: async () => ({ quota: 1e12, usage: 0 }) } });
    const { createFilmSaver } = await import('../saver');
    let last: { state: string; pct: number; mode: string } | null = null;
    const s = createFilmSaver((st) => { last = st; });
    void s.start('https://sang.test/media/film.mp4', { movie: 'film', title: 'Film' }, { size: SIZE, etag: 'e3', type: 'video/mp4' });
    await wait(() => last?.state === 'saved');
    expect(last).toMatchObject({ state: 'saved', pct: 100, mode: 'full' });
    s.stop();
  });

  it('carries on after a skip, then fills in what is behind', async () => {
    const { createFilmSaver } = await import('../saver');
    let last: { state: string; pct: number } | null = null;
    const s = createFilmSaver((st) => { last = st; });
    void s.start('https://sang.test/media/film.mp4', { movie: 'film', title: 'Film' }, { size: SIZE, etag: 'e2', type: 'video/mp4' });
    await new Promise((r) => setTimeout(r, 40));
    s.setProgress(0.5, SIZE);
    await wait(() => last?.state === 'saved');
    expect(last).toMatchObject({ state: 'saved', pct: 100 });
    s.stop();
  });

  it('lets go of a piece when the connection goes silent, and asks again', async () => {
    const F = (globalThis as unknown as { SangFilms: { watchdog: (ctl: AbortController) => { poke: () => void; stop: () => void } } }).SangFilms;
    F.watchdog = (ctl) => {   // the same, without the 15 seconds
      let t = setTimeout(() => ctl.abort(), 150);
      return { poke() { clearTimeout(t); t = setTimeout(() => ctl.abort(), 150); }, stop() { clearTimeout(t); } };
    };
    const answer = fetch;
    let silent = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (silent) return answer(url, init);
      silent++;
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array(CHUNK * 1.5));   // then nothing, and no end
          init?.signal?.addEventListener('abort', () => c.error(new DOMException('Stopped', 'AbortError')));
        },
      });
      return new Response(body, { status: 206, headers: { 'Content-Range': `bytes 0-${SIZE - 1}/${SIZE}` } });
    });
    const { createFilmSaver } = await import('../saver');
    let last: { state: string; pct: number } | null = null;
    const s = createFilmSaver((st) => { last = st; });
    void s.start('https://sang.test/media/film.mp4', { movie: 'film', title: 'Film' }, { size: SIZE, etag: 'e4', type: 'video/mp4' });
    await wait(() => last?.state === 'saved');
    expect(last).toMatchObject({ state: 'saved', pct: 100 });
    expect(fetched[0]).toBe(1);   // from the piece that never came
    s.stop();
  });
});
