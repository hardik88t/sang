// Devices for the browser tests, each a page of its own.
import { expect, type Browser, type Page } from '@playwright/test';
import type { Player } from '../src/index';
import type { Room } from './room';

declare global { interface Window { player: Player; said: string[]; places: Array<{ key: string; pos: number; leaving: boolean }>; net(on: boolean): void } }

export async function join(room: Room, browser: Browser, who: string, touch = true): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => { if (!/without opened/.test(e.message)) console.log(who, e); });       // Vite's own socket, which is off here
  await page.goto(`${room.base}/?who=${who}`);
  await page.waitForFunction(() => window.player?.room.get().view);
  if (touch) await page.mouse.click(700, 500);
  return page;
}
export const put = (p: Page, file: string, pos = 0) => p.evaluate(([key, at]) => { window.player.ask({ do: 'put', item: { key: `url:${key}`, title: key }, pos: at }); }, [file, pos] as const);
/** How far each is into the film at the same moment, by the machine's one clock. */
export async function places(...pages: Page[]) {
  const read = await Promise.all(pages.map((p) => p.evaluate(() => { const v = window.player.video; return { at: Date.now(), time: v.currentTime, rate: v.paused ? 0 : v.playbackRate }; })));
  const t = read[0]!.at;
  return read.map((r) => r.time + ((t - r.at) / 1000) * r.rate);
}
export async function apart(a: Page, b: Page) {
  const all: number[] = [];
  for (let i = 0; i < 9; i += 1) { const [x, y] = await places(a, b); all.push(Math.abs(x! - y!) * 1000); await a.waitForTimeout(100); }
  return Math.round(all.sort((x, y) => x - y)[4]!);
}
export const running = (p: Page) => expect.poll(() => p.evaluate(() => !window.player.video.paused && window.player.video.currentTime > 0.3), { timeout: 15_000 }).toBe(true);
