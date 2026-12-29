// How fast a page comes up, on a phone with a slow connection, with nothing kept from before.
import { gzipSync } from 'node:zlib';
import type { BrowserContext, Page } from '@playwright/test';

export interface Load {
  /** Milliseconds until something is on screen. */
  first: number;
  /** Milliseconds until the largest thing is. */
  largest: number;
  /** How much things jumped about: 0 is not at all. */
  shift: number;
  /** Kilobytes of script the page asked for before it was up and began on what can wait, zipped as Cloudflare would: the test's own server zips worse. */
  script: number;
  /** Kilobytes that came over the line, as they were sent. */
  style: number;
  everything: number;
  requests: number;
  /** Milliseconds the page didn't answer to touch, over 50 at a time. */
  stuck: number;
}

interface Seen {
  first: number;
  largest: number;
  shift: number;
  stuck: number;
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
    const seen = { first: 0, largest: 0, shift: 0, stuck: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const watch = (type: string, note: (entry: PerformanceEntry) => void) =>
      new PerformanceObserver((list) => list.getEntries().forEach(note)).observe({ type, buffered: true });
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
  const scripts = new Map<string, Promise<Buffer>>();
  page.on('response', (answer) => {
    if (answer.request().resourceType() === 'script') scripts.set(answer.url(), answer.body());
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
  // The page says itself when it is up (ui/quiet.ts). What it asks for from then on is for later, and nobody waits for it.
  const early = await page.evaluate(() => {
    const up = performance.getEntriesByName('up')[0]?.startTime ?? Number.POSITIVE_INFINITY;
    return performance.getEntriesByType('resource').flatMap((file) => (file.startTime < up ? [file.name] : []));
  });
  const needed = await Promise.all(early.flatMap((address) => scripts.get(address) ?? []));
  const script = needed.reduce((sum, body) => sum + gzipSync(body, { level: 9 }).length, 0);
  await page.close();
  const kb = (count: number) => Math.round(count / 1000);
  return {
    first: Math.round(seen.first),
    largest: Math.round(seen.largest),
    shift: Math.round(seen.shift * 1000) / 1000,
    stuck: Math.round(seen.stuck),
    script: kb(script),
    style: kb(bytes.style),
    everything: kb(bytes.all),
    requests: kinds.size,
  };
}
