// Watching together: a held reaction is a big one, reactions stay over the seek
// bar, and chat messages take reactions.
import { test, expect, type Page } from '@playwright/test';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const port = 8300 + (process.pid % 500);
const base = `http://127.0.0.1:${port}`;
let dir = '';
let server: ChildProcess | null = null;

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-together-'));
  fs.mkdirSync(path.join(dir, 'films'));
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=60:size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=60',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', path.join(dir, 'films', 'Test film.mp4')], { stdio: 'ignore' });
  server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MOVIES_DIR: path.join(dir, 'films'), SANG_DIR: path.join(dir, 'converted'), SANG_SETTINGS_FILE: path.join(dir, 'settings.json'), XDG_STATE_HOME: path.join(dir, 'state') },
    stdio: 'ignore',
  });
  await expect.poll(() => fetch(`${base}/api/me`).then((r) => r.ok, () => false), { timeout: 15_000 }).toBe(true);
});
test.afterAll(() => {
  server?.kill('SIGTERM');
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

const playing = (page: Page) => page.locator('video').first().evaluate((v: HTMLVideoElement) => !v.paused);
const shot = (page: Page, name: string) => (process.env.SANG_SHOTS ? page.screenshot({ path: path.join(process.env.SANG_SHOTS, `${test.info().project.name}-${name}.png`) }) : null);

test('big reactions, marks on the seek bar, reactions in the chat and typing', async ({ browser, page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('wp-name', 'Asha'); });
  const other = await browser.newContext();
  const page2 = await other.newPage();
  page2.on('pageerror', (e) => errors.push(e.message));
  await page2.addInitScript(() => { localStorage.setItem('wp-name', 'Ravi'); });
  await page.goto(`${base}/r/movie-night`);
  await page2.goto(`${base}/r/movie-night`);
  await page.getByRole('button', { name: 'Add videos', exact: true }).first().click();
  await page.getByRole('dialog').or(page.getByRole('region', { name: 'Add videos' })).getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(true);
  await page.keyboard.press('Escape');

  // Typing, then a reaction on the message.
  await page.getByPlaceholder('Chat…').pressSequentially('Hello', { delay: 30 });
  await expect(page2.getByText('Asha is typing…')).toBeVisible();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page2.getByText('Asha is typing…')).toHaveCount(0);
  await page2.getByText('Hello').hover();
  await page2.getByRole('button', { name: 'React to this message' }).click();
  await page2.getByRole('group', { name: 'Pick a reaction' }).getByRole('button', { name: '😂' }).click();
  await expect(page.getByRole('button', { name: '😂 from Ravi' })).toBeVisible();
  await page.getByRole('button', { name: '😂 from Ravi' }).click();
  await expect(page2.getByRole('button', { name: '😂 from Ravi, Asha' })).toContainText('2');

  // "." is this moment, to tap.
  await page.getByPlaceholder('Chat…').fill('. look');
  await expect(page.getByText('sends this moment')).toBeVisible();
  await shot(page, 'dot');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const time = page2.locator('ol').getByRole('button', { name: /^0:\d\d$/ });
  await expect(time).toBeVisible();
  await shot(page2, 'time');
  const at = Number((await time.textContent())!.slice(2));
  await time.click();
  await expect.poll(() => page.locator('video').first().evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(at + 2);

  // Held down: a huge one for the other person, with its effect.
  await page.getByRole('button', { name: 'Reactions', exact: true }).click();
  await page.getByRole('button', { name: '🍿' }).first().click({ delay: 1200 });
  await expect(page2.locator('.sang-fx-kernel').first()).toBeAttached({ timeout: 3000 });
  await page2.waitForTimeout(700);
  await shot(page2, 'popcorn');
  await expect(page2.locator('.sang-float')).toHaveCount(1);
  // See-through, so it doesn't get in the way of the film.
  expect(await page2.locator('.sang-float').evaluate((e) => Number(getComputedStyle(e).opacity))).toBeLessThanOrEqual(0.7);
  expect(await page2.locator('.sang-float > span').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(90);
  for (const [emoji, name] of [['🎉', 'confetti'], ['😘', 'kisses'], ['😱', 'shock']]) {
    await page.getByRole('button', { name: emoji }).first().click({ delay: 1200 });
    await page2.waitForTimeout(600);
    await shot(page2, name!);
  }

  // Paused: the marks are over the seek bar.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('k');
  await expect.poll(() => playing(page2)).toBe(false);
  await page.locator('.sang-watch-player').hover();
  await expect(page.locator('.sang-seek-marks > span').filter({ visible: true }).first()).toBeVisible();
  await shot(page, 'paused');
  expect(errors).toEqual([]);
  await other.close();
});
