import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isLive } from './live.ts';

const NEW = '2026.02.02.1200-bbbbbbb';
const OLD = '2026.02.01.1200-aaaaaaa';
const MINUTE = 60_000;
const start = Date.UTC(2026, 1, 2, 12);

/** What the site's machine says after so many ms: a version, or the status of an error. */
let site: (ms: number) => string | number;
let page: string;
beforeEach(() => {
  vi.useFakeTimers({ now: start });
  page = '<script src="/assets/index.js"></script>';
  vi.stubGlobal('fetch', async (address: string) => {
    vi.advanceTimersByTime(100);
    const { pathname } = new URL(address);
    const said = site(Date.now() - start);
    if (typeof said === 'number') return new Response('Internal error', { status: said });
    if (pathname === '/api/health') return Response.json({ ok: true, version: said });
    return new Response(pathname === '/' ? page : '');
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const look = async (patience = MINUTE) => {
  const pause = async (ms: number) => vi.advanceTimersByTime(ms);
  return { wrong: await isLive('beta.test', NEW, { patience, pause }), after: Date.now() - start };
};

it('is live once five answers in a row are the new version’s', async () => {
  let asked = 0;
  site = () => (asked++ % 4 === 1 && asked < 30 ? OLD : NEW); // some machines have it, others don't yet
  expect((await look()).wrong).toBeNull();
});

it('waits for minutes while the version before does the work', async () => {
  site = (ms) => (ms < 4 * MINUTE ? OLD : NEW);
  const { wrong, after } = await look();
  expect(wrong).toBeNull();
  expect(after).toBeGreaterThan(4 * MINUTE);
});

it('gives up when it never comes', async () => {
  site = () => OLD;
  const { wrong, after } = await look();
  expect(wrong).toContain(OLD);
  expect(after).toBeLessThan(5.2 * MINUTE);
});

it('gives up after a minute when the new version is broken, however late it came', async () => {
  site = (ms) => (ms < 2 * MINUTE ? OLD : 500);
  const { wrong, after } = await look();
  expect(wrong).toBe('health: 500 Internal error');
  expect(after).toBeLessThan(3.2 * MINUTE);
});

it('is not live without its page', async () => {
  site = () => NEW;
  page = 'Nothing here';
  expect((await look()).wrong).toBe('page: 200');
});

it('takes a slow address the first time', async () => {
  site = (ms) => (ms < 4 * MINUTE ? 522 : NEW);
  expect((await look(5 * MINUTE)).wrong).toBeNull();
});
