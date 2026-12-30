// How fast a page comes up, on a phone with a slow connection, with nothing kept from before.
import { gzipSync } from 'node:zlib';
import type { BrowserContext, Page, Response } from '@playwright/test';

export interface Load {
  /** Milliseconds until something is on screen. */
  first: number;
  /** Milliseconds until the largest thing is. */
  largest: number;
  /** Milliseconds until the page is there, with what it shows. */
  up: number;
  /** How much things jumped about: 0 is not at all. */
  shift: number;
  /** Kilobytes of script the page asked for before it was up and began on what can wait, zipped as Cloudflare would: the test's own server zips worse. */
  script: number;
  /** Kilobytes that came over the line, as they were sent. */
  style: number;
  everything: number;
  requests: number;
  /** Scripts it only asked for once the main one had run, and waited for: each is a round trip too many. */
  late: string[];
  /** Scripts of its workers, asked for before it was up. They aren't in `script` and `late`: it doesn't wait for them. */
  workers: string[];
  /** Milliseconds the page didn't answer to touch, over 50 at a time. */
  stuck: number;
}

interface Seen {
  first: number;
  largest: number;
  shift: number;
  stuck: number;
  /** When the script of vite/firstLoad.ts had run: on a busy computer that can be after the main one came. */
  ahead: number;
}

/** Slows this page's processor, as a cheap phone's is next to a laptop's. */
export async function slowDown(page: Page, times: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: times });
}

/** Opens an address in a new page and says how it came up. `ready` waits for what makes the page usable. */
export async function measureLoad(
  context: BrowserContext,
  address: string,
  ready: (page: Page) => Promise<unknown>,
  slower = 4,
): Promise<Load> {
  const page = await context.newPage();
  await page.addInitScript(() => {
    const seen = { first: 0, largest: 0, shift: 0, stuck: 0, ahead: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const watch = (type: string, note: (entry: PerformanceEntry) => void) =>
      new PerformanceObserver((list) => list.getEntries().forEach(note)).observe({ type, buffered: true });
    const ran = ({ target }: Event) => {
      if (target instanceof HTMLScriptElement && target.src.includes('/first-')) seen.ahead = performance.now();
    };
    document.addEventListener('load', ran, true);
    watch('paint', (entry) => {
      if (entry.name === 'first-contentful-paint') seen.first = entry.startTime;
    });
    watch('largest-contentful-paint', (entry) => {
      seen.largest = entry.startTime;
    });
    watch('layout-shift', (entry) => {
      const { value, hadRecentInput } = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!hadRecentInput) seen.shift += value;
    });
    watch('longtask', (entry) => {
      seen.stuck += entry.duration - 50;
    });
  });
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  const kinds = new Map<string, string>();
  const bytes = { style: 0, all: 0 };
  const scripts = new Map<string, Response>();
  const workers: string[] = [];
  page.on('worker', (worker) => workers.push(worker.url()));
  page.on('response', (answer) => {
    if (answer.request().resourceType() === 'script') scripts.set(answer.url(), answer);
  });
  session.on('Network.responseReceived', ({ requestId, type }) => kinds.set(requestId, type));
  session.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    bytes.all += encodedDataLength;
    if (kinds.get(requestId) === 'Stylesheet') bytes.style += encodedDataLength;
  });
  await slowDown(page, slower);
  await page.goto(address, { waitUntil: 'commit' });
  await ready(page);
  await page.waitForLoadState('networkidle');
  const seen = await page.evaluate(() => (window as unknown as { seen: Seen }).seen);
  const { up, needed, late, early } = await page.evaluate(untilUp, { ahead: seen.ahead, workers });
  // Only of these: one that's still on its way when the page closes would never have a body.
  const bodies = await Promise.all(needed.flatMap((address) => scripts.get(address)?.body() ?? []));
  const script = bodies.reduce((sum, body) => sum + gzipSync(body, { level: 9 }).length, 0);
  await page.close();
  const kb = (count: number) => Math.round(count / 1000);
  return {
    first: Math.round(seen.first),
    largest: Math.round(seen.largest),
    up: Math.round(up),
    shift: Math.round(seen.shift * 1000) / 1000,
    stuck: Math.round(seen.stuck),
    script: kb(script),
    style: kb(bytes.style),
    everything: kb(bytes.all),
    requests: kinds.size,
    late,
    workers: early,
  };
}

/** Runs in the page, which says itself when it is up (ui/quiet.ts). What it asks for from then on is for later. */
function untilUp({ ahead, workers }: { ahead: number; workers: string[] }) {
  const up = performance.getEntriesByName('up')[0]?.startTime ?? 0;
  const scripts = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(
    ({ name, startTime }) => name.endsWith('.js') && startTime < up,
  );
  const asked = scripts.filter(({ name }) => !workers.includes(name));
  const main = document.querySelector<HTMLScriptElement>('script[type=module]')?.src;
  const there = asked.find(({ name }) => name === main)?.responseEnd ?? 0;
  const paths = (of: PerformanceResourceTiming[]) => of.map(({ name }) => new URL(name).pathname);
  return {
    up,
    needed: asked.map(({ name }) => name),
    late: paths(asked.filter(({ startTime }) => startTime > Math.max(there, ahead))),
    early: paths(scripts.filter(({ name }) => workers.includes(name))),
  };
}
