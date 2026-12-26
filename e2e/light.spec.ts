// The soft light in the dark theme: in the blank bars beside a video, around one without any.
import { test, expect } from '@playwright/test';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const port = 8900 + (process.pid % 90);
const base = `http://127.0.0.1:${port}`;
let dir = '';
let server: ChildProcess | null = null;

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-light-'));
  fs.mkdirSync(path.join(dir, 'films'));
  for (const [name, size] of [['Square', '480x360'], ['Wide', '960x400'], ['Usual', '640x360']]) {
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `mandelbrot=size=${size}:rate=12:start_scale=0.4`, '-t', '20',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, 'films', `${name}.mp4`)], { stdio: 'ignore' });
  }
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

for (const [film, bars] of [['Square', 2], ['Wide', 2], ['Usual', 0]] as const) {
  test(`soft light: ${film}`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('wp-name', 'Asha');
      if (!localStorage.getItem('wp-prefs')) localStorage.setItem('wp-prefs', JSON.stringify({ theme: 'dark' }));
    });
    await page.goto(`${base}/r/movie-night`);
    await page.getByRole('button', { name: 'Add videos', exact: true }).first().click();
    const add = page.getByRole('dialog').or(page.getByRole('region', { name: 'Add videos' }));
    await add.locator('li, article, div').filter({ hasText: film }).filter({ has: page.getByRole('button', { name: 'Play', exact: true }) }).last().getByRole('button', { name: 'Play', exact: true }).click();
    const video = page.locator('video').first();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.5);
    await page.keyboard.press('Escape');

    const light = page.locator('.sang-bar-light');
    const around = () => page.locator('.sang-watch-player').evaluate((el) => getComputedStyle(el).boxShadow !== 'none' && el.classList.contains('is-lit'));
    await expect(light).toHaveCount(bars);
    for (const one of await light.all()) expect(await one.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
    expect(await around()).toBe(bars === 0);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(3500);
    if (process.env.SANG_SHOTS) await page.screenshot({ path: path.join(process.env.SANG_SHOTS, `${test.info().project.name}-light-${film.toLowerCase()}.png`) });

    // The light theme has none.
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    for (const one of await light.all()) await expect(one).toBeHidden();
    if (!bars) expect(await around()).toBe(false);
  });
}
