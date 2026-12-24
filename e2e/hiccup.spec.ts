// A busy phone hiccups now and then with plenty of the film loaded. The room waits
// for a real stall, never for a hiccup: it used to stop everyone each time, and the
// jump back into line set off the next stop.
import { test, expect, type Page } from '@playwright/test';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

let tmp = '';
let base = '';
let server: ChildProcess;

test.beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-hiccup-'));
  for (const d of ['films', 'converted', 'state']) fs.mkdirSync(path.join(tmp, d));
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=90:size=320x180:rate=24', '-f', 'lavfi', '-i', 'sine=duration=90',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', path.join(tmp, 'films', 'Test.mp4')], { stdio: 'ignore' });
  const port = await new Promise<number>((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MOVIES_DIR: path.join(tmp, 'films'), SANG_DIR: path.join(tmp, 'converted'), SANG_SETTINGS_FILE: path.join(tmp, 'settings.json'), XDG_STATE_HOME: path.join(tmp, 'state') },
    stdio: 'ignore',
  });
  await expect.poll(() => fetch(`${base}/api/me`).then((r) => r.ok, () => false), { timeout: 15_000 }).toBe(true);
});
test.afterAll(() => { server?.kill('SIGTERM'); fs.rmSync(tmp, { recursive: true, force: true }); });

const film = (p: Page) => p.locator('video').first();
const count = (p: Page) => film(p).evaluate((v: HTMLVideoElement) => {
  const w = window as unknown as { stops: number };
  w.stops = 0;
  v.addEventListener('pause', () => { w.stops++; });
});
const stops = (p: Page) => p.evaluate(() => (window as unknown as { stops: number }).stops);
const at = (p: Page) => film(p).evaluate((v: HTMLVideoElement) => v.currentTime);

test('a hiccup stops nobody, a real stall stops everybody until it is over', async ({ browser }) => {
  const open = async (name: string) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.addInitScript((n) => { localStorage.setItem('wp-name', n); }, name);
    await p.goto(`${base}/r/movie-night`);
    return p;
  };
  const a = await open('Asha');
  await a.getByRole('button', { name: 'Add videos', exact: true }).first().click();
  await a.getByRole('dialog').or(a.getByRole('region', { name: 'Add videos' })).getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect.poll(() => at(a), { timeout: 10_000 }).toBeGreaterThan(1);
  const b = await open('Ravi');
  // The film may need a tap on a page nobody has touched.
  await b.mouse.click(5, 5);
  await expect.poll(() => at(b), { timeout: 10_000 }).toBeGreaterThan(2);
  await a.waitForTimeout(1500);

  await count(a);
  await count(b);
  const from = await at(a);
  await film(b).evaluate(async (v) => {
    for (let i = 0; i < 6; i++) {
      v.dispatchEvent(new Event('waiting'));
      await new Promise((r) => setTimeout(r, 400));
      v.dispatchEvent(new Event('playing'));
      await new Promise((r) => setTimeout(r, 600));
    }
  });
  expect(await stops(a)).toBe(0);
  expect(await stops(b)).toBe(0);
  expect(await at(a) - from).toBeGreaterThan(5);

  await film(b).evaluate((v) => { Object.defineProperty(v, 'readyState', { configurable: true, get: () => 2 }); });
  await expect.poll(() => film(a).evaluate((v: HTMLVideoElement) => v.paused), { timeout: 5000 }).toBe(true);
  await film(b).evaluate((v) => { delete (v as unknown as { readyState?: number }).readyState; v.dispatchEvent(new Event('canplay')); });
  await expect.poll(() => film(a).evaluate((v: HTMLVideoElement) => v.paused), { timeout: 5000 }).toBe(false);
});
