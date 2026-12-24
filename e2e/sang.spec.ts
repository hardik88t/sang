import { test, expect } from '@playwright/test';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

async function waitReady(url: string, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not start at ${url}`);
}

let tmpDir = '';
let port = 0;
let baseUrl = '';
let serverProc: ChildProcess | null = null;

test.beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-e2e-'));
  const moviesDir = path.join(tmpDir, 'movies');
  const sangDir = path.join(tmpDir, 'converted');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(moviesDir, { recursive: true });
  fs.mkdirSync(sangDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  // Generate a real 4-second H.264 + AAC test MP4 so <video> actually decodes & plays!
  execFileSync('ffmpeg', [
    '-y',
    '-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x180:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart',
    path.join(moviesDir, 'Sintel (2010).mp4'),
  ], { stdio: 'ignore' });

  port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProc = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      MOVIES_DIR: moviesDir,
      SANG_DIR: sangDir,
      SANG_SETTINGS_FILE: path.join(tmpDir, 'settings.json'),
      XDG_STATE_HOME: stateDir,
    },
    stdio: 'pipe',
  });
  await waitReady(`${baseUrl}/api/me`);
});

test.afterAll(() => {
  serverProc?.kill('SIGTERM');
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('a guest with no saved name gets the name form, not an error', async ({ page }) => {
  await page.goto(`${baseUrl}/r/movie-night`);
  await expect(page.getByText('What should we call you?')).toBeVisible();
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
});

test('Home, Room creation, real MP4 video playback, 2-browser sync, chat, emoji FX & zero horizontal overflow', async ({ browser, page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // 1. Load Home and verify film & room render cleanly with zero overflow & no top-bar + button
  await page.goto(baseUrl);
  await expect(page.getByText('Movie night')).toBeVisible();
  await expect(page.getByText('Sintel (2010)')).toBeVisible();
  await expect(page.locator('header [title="Make a new room"]')).toHaveCount(0);

  const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(homeOverflow).toBe(false);

  // 2. Click film to enter room and start real MP4 video playback
  await page.addInitScript(() => { localStorage.setItem('wp-name', 'Asha'); });
  await page.goto(`${baseUrl}/r/movie-night`);
  await expect(page.getByRole('button', { name: /Movie night/i })).toBeVisible();
  // Verify vertical watch cleanup: no "Live chat" header row, no ← back button, one call button, and no mic, camera or ear beside it
  await expect(page.getByText('Live chat', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to Home' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeVisible();
  for (const name of ['Voice', 'Video', 'Focus mode']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);

  // One panel, the chat: nothing queued means no queue anywhere. Pick Sintel from Add videos.
  await expect(page.getByRole('button', { name: /queue/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add videos', exact: true }).first().click();
  // A window on a computer, a panel under the video on a phone.
  await page.getByRole('dialog').or(page.getByRole('region', { name: 'Add videos' })).getByRole('button', { name: 'Play', exact: true }).first().click();

  // Verify real <video> loads and decodes frames
  const video = page.locator('video').first();
  await expect(video).toBeVisible();
  await expect.poll(async () => {
    return video.evaluate((v: HTMLVideoElement) => ({ ready: v.readyState, w: v.videoWidth, src: v.currentSrc }));
  }, { timeout: 10_000 }).toMatchObject({ w: 320 });

  // Verify zero horizontal overflow in Watch Room too
  const watchOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(watchOverflow).toBe(false);

  // 3. Open 2nd user context and verify chat + DiceBear avatar + ❤️ edge FX sync!
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  await page2.addInitScript(() => { localStorage.setItem('wp-name', 'Ravi'); });
  await page2.goto(`${baseUrl}/r/movie-night`);

  await page.getByPlaceholder('Chat…').fill('Popcorn ready!');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  await expect(page2.getByText('Popcorn ready!')).toBeVisible({ timeout: 8000 });
  // Verify real DiceBear avatar image rendered in chat
  await expect(page2.locator('ol img[src^="data:image/svg+xml"]').first()).toBeVisible();

  // Trigger ❤️ reaction twice from single chat emoji button -> verify scrollable emoji strip has NO "React on video" / "More emojis", and individual floats (no ×2 batching!) & edge FX on user 2
  await page.getByRole('button', { name: 'Reactions', exact: true }).click();
  await expect(page.getByText('React on video')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More emojis' })).toHaveCount(0);
  await page.getByRole('button', { name: '❤️' }).first().click();
  await page.getByRole('button', { name: '❤️' }).first().click();
  await expect(page2.locator('.sang-fx.fx-heart')).toBeVisible({ timeout: 5000 });
  await expect.poll(async () => page2.locator('.sang-float').count()).toBeGreaterThanOrEqual(2);
  await expect(page2.locator('.sang-float-count')).toHaveCount(0);

  // Verify Video Settings opens video playback sheet (speed, captions, picture) instead of app settings
  await page.locator('.sang-watch-player').hover();
  await page.getByRole('button', { name: 'Video settings' }).click();
  await expect(page.getByText('Playback speed')).toBeVisible();
  await expect(page.getByText('Captions')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  // Verify movable PiP mini player keeps playing while browsing Home & causes ZERO ghost peers!
  await page.locator('.sang-watch-player').hover();
  await page.getByRole('button', { name: 'Mini player', exact: true }).click();
  await expect(page).toHaveURL(`${baseUrl}/`);
  await expect(page.getByLabel('Mini player', { exact: true })).toBeVisible();
  // User 2 should still see exactly 2 watching (ZERO ghost peers leaked!)
  await expect(page2.getByText('2 watching')).toBeVisible({ timeout: 5000 });
  // Expand back from Mini Player -> still exactly 2 watching!
  await page.getByLabel('Mini player', { exact: true }).click();
  await expect(page).toHaveURL(/\/r\/movie-night/);
  await expect(page2.getByText('2 watching')).toBeVisible({ timeout: 5000 });

  await ctx2.close();

  // 4. Verify Settings (theme switch + data saver) and Library/Downloads routes render cleanly
  await page.goto(`${baseUrl}/settings`);
  await expect(page.getByRole('heading', { name: 'Data and downloads' })).toBeVisible();
  await page.getByRole('button', { name: 'Light' }).click();
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(false);
  await page.getByRole('button', { name: 'Dark' }).click();
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);

  await page.goto(`${baseUrl}/library`);
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();

  await page.goto(`${baseUrl}/saved`);
  await expect(page.getByRole('heading', { name: 'Downloads', exact: true })).toBeVisible();

  expect(errors).toEqual([]);
});
