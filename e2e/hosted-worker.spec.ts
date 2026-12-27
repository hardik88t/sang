import { test, expect } from '@playwright/test';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import http from 'node:http';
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

async function waitReady(url: string, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Worker did not start at ${url}`);
}

let tmpDir = '';
let workerPort = 0;
let mediaPort = 0;
let workerUrl = '';
let mediaUrl = '';
let wranglerProc: ChildProcess | null = null;
let mediaServer: http.Server | null = null;

test.beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-worker-e2e-'));
  const mp4Path = path.join(tmpDir, 'sample.mp4');
  execFileSync('ffmpeg', [
    '-y',
    '-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x180:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart',
    mp4Path,
  ], { stdio: 'ignore' });
  const mp4Bytes = fs.readFileSync(mp4Path);

  mediaPort = await freePort();
  mediaUrl = `http://127.0.0.1:${mediaPort}/sample.mp4`;
  mediaServer = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', 'video/mp4');
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      const start = m ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(Number(m[2]), mp4Bytes.length - 1) : mp4Bytes.length - 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${mp4Bytes.length}`,
        'Content-Length': String(end - start + 1),
      });
      res.end(mp4Bytes.subarray(start, end + 1));
    } else {
      res.writeHead(200, { 'Content-Length': String(mp4Bytes.length) });
      res.end(mp4Bytes);
    }
  });
  await new Promise<void>((r) => mediaServer!.listen(mediaPort, '127.0.0.1', r));

  // Build worker assets from apps/web/dist
  const assetsDir = path.join(tmpDir, 'assets');
  fs.cpSync(path.join(process.cwd(), 'apps', 'web', 'dist'), assetsDir, { recursive: true });

  workerPort = await freePort();
  workerUrl = `http://127.0.0.1:${workerPort}`;
  const persistDir = path.join(tmpDir, 'state');
  const wranglerCfg = path.join(tmpDir, 'wrangler.json');
  fs.writeFileSync(wranglerCfg, JSON.stringify({
    name: 'sang-e2e',
    main: path.join(process.cwd(), 'worker', 'src', 'index.js'),
    compatibility_date: '2026-12-01',
    assets: {
      directory: assetsDir,
      binding: 'ASSETS',
      run_worker_first: ['/', '/login', '/signin', '/invite/*', '/library', '/libraries', '/playlist/*', '/l/*', '/saved', '/admin', '/settings', '/share', '/ws', '/api/*', '/r/*'],
      html_handling: 'none',
      not_found_handling: 'none',
    },
    durable_objects: { bindings: [{ name: 'ROOMS', class_name: 'Room' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['Room'] }],
    d1_databases: [{
      binding: 'DB',
      database_name: 'sang',
      database_id: '00000000-0000-0000-0000-000000000000',
      migrations_dir: path.join(process.cwd(), 'worker', 'migrations'),
    }],
    vars: {
      SANG_PUBLIC_URL: workerUrl,
      SANG_SIGNUPS: 'closed',
      SANG_SWITCHES: '{}',
      SANG_SETUP_CODE: 'e2e-setup-code',
    },
  }));

  execFileSync('wrangler', ['d1', 'migrations', 'apply', 'sang', '--local', '--persist-to', persistDir, '-c', wranglerCfg, '-y'], {
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    stdio: 'ignore',
  });

  wranglerProc = spawn('wrangler', ['dev', '--local', '--ip', '127.0.0.1', '--port', String(workerPort), '--inspector-port', '0', '--persist-to', persistDir, '-c', wranglerCfg], {
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    stdio: 'pipe',
  });
  await waitReady(`${workerUrl}/api/me`);
});

test.afterAll(() => {
  wranglerProc?.kill('SIGTERM');
  mediaServer?.close();
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Hosted Worker: Account-only login, Admin Console, 1-time invite & live MP4 playback in DO room', async ({ browser, page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. Signed-out visit to /r/demo redirects to /login?next=/r/demo
  await page.goto(`${workerUrl}/r/demo`);
  await expect(page).toHaveURL(/\/login\?next=%2Fr%2Fdemo/);

  // 2. First admin sign-up via API/UI (first user creates owner admin)
  const signupRes = await page.request.post(`${workerUrl}/api/auth/signup`, {
    data: { username: 'owner', password: 'owner-password', code: 'e2e-setup-code' },
  });
  expect(signupRes.status()).toBe(201);

  // 3. Visit Admin Console (/admin) — verify it renders completely (NOT blank!)
  await page.goto(`${workerUrl}/admin`);
  await expect(page.getByRole('heading', { name: 'Admin console' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What rooms can do' })).toBeVisible();

  // Create a 1-time invite link from Admin UI
  await page.getByRole('button', { name: 'Invite link', exact: true }).click();
  await expect(page.getByText('Invite links not used yet')).toBeVisible();
  const codeText = (await page.locator('code').first().textContent())?.trim() || '';
  expect(codeText.length).toBeGreaterThanOrEqual(16);

  // 4. Friend redeems 1-time invite link in a 2nd browser context
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  await page2.goto(`${workerUrl}/invite/${codeText}`);
  await expect(page2.getByText('One-time invite')).toBeVisible();
  await page2.getByLabel('Username', { exact: true }).fill('friend1');
  await page2.getByLabel('Password', { exact: true }).fill('friend-password-1');
  await page2.getByRole('button', { name: 'Create account' }).click();
  await expect(page2).toHaveURL(`${workerUrl}/`);

  // 4b. Re-visiting the used invite immediately flags it on page load without waiting for submit
  const ctx3 = await browser.newContext();
  const page3 = await ctx3.newPage();
  await page3.goto(`${workerUrl}/invite/${codeText}`);
  await expect(page3.getByText(/already been used/i)).toBeVisible({ timeout: 8000 });
  await ctx3.close();

  // 4c. A sign-in link from the admin's ⋮ menu: one tap signs the friend in on a new device, once.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: workerUrl });
  await page.reload();
  await page.getByRole('button', { name: 'More for owner' }).click();
  await expect(page.getByRole('button', { name: /Copy sign-in link/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More for friend1' }).click();
  await page.getByRole('button', { name: /Copy sign-in link/ }).click();
  await expect(page.getByText(/Sign-in link for friend1 copied/)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  // Opened by someone signed in, it asks first and stays unused.
  await page.goto(link);
  await expect(page.getByText(/You’re signed in as owner/)).toBeVisible();
  const ctx4 = await browser.newContext();
  const page4 = await ctx4.newPage();
  page4.on('pageerror', (e) => errors.push(e.message));
  await page4.goto(link);
  await expect(page4).toHaveURL(`${workerUrl}/`);
  expect((await (await page4.request.get(`${workerUrl}/api/me`)).json()).user).toEqual({ name: 'friend1', admin: false });
  await ctx4.close();
  const ctx5 = await browser.newContext();
  const page5 = await ctx5.newPage();
  await page5.goto(link);
  await expect(page5.getByText(/already used or has run out/)).toBeVisible();
  await ctx5.close();

  // 5. Owner creates a room and plays a real direct MP4 video inside the DO room
  await page.goto(`${workerUrl}/rooms`);
  await page.getByRole('button', { name: /^(New room|Make the first one)$/ }).click();
  // Verify random room name suggestion is pre-filled by default and editable
  const prefilledName = await page.getByPlaceholder('Movie night').inputValue();
  expect(prefilledName.trim().length).toBeGreaterThan(0);
  await page.getByPlaceholder('Movie night').fill('Hosted Party');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/r\/hosted-party-/);

  const roomPath = new URL(page.url()).pathname;

  // Friend joins the same room (no guest name prompt!)
  await page2.goto(`${workerUrl}${roomPath}`);
  await expect(page2.getByRole('button', { name: /Hosted Party/i })).toBeVisible();

  // Owner pastes direct MP4 link via "Play a link" sheet -> both browsers decode real frames!
  await page.getByRole('button', { name: 'Play a link' }).first().click();
  await page.getByPlaceholder(/https:\/\/…/).fill(mediaUrl);
  await page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true }).click();

  await expect.poll(async () => {
    return page.locator('video').first().evaluate((v: HTMLVideoElement) => ({ ready: v.readyState, w: v.videoWidth }));
  }, { timeout: 15_000 }).toMatchObject({ w: 320 });

  await expect.poll(async () => {
    return page2.locator('video').first().evaluate((v: HTMLVideoElement) => ({ ready: v.readyState, w: v.videoWidth }));
  }, { timeout: 15_000 }).toMatchObject({ w: 320 });

  // The link is in the Library of whoever played it, and not in the friend's.
  await page.goto(`${workerUrl}/library`);
  await expect(page.getByRole('button', { name: 'More for sample' }).first()).toBeVisible();
  const friends = await (await page2.request.get(`${workerUrl}/api/libraries`)).json();
  expect(friends.media).toEqual([]);

  // Into a new playlist from its menu, out again, and it's still in the Library.
  await page.getByRole('button', { name: 'More for sample' }).first().click();
  await page.getByRole('button', { name: 'Save to playlist' }).click();
  await page.getByRole('button', { name: 'New playlist' }).last().click();
  await page.getByLabel('Playlist name').fill('Weekend');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: /Weekend/ }).first().click();
  await expect(page).toHaveURL(/\/playlist\/weekend-/);
  await page.getByRole('button', { name: 'More for sample' }).click();
  await page.getByRole('button', { name: /Remove from Weekend/ }).click();
  await expect(page.getByText('Nothing here yet.')).toBeVisible();
  await page.goto(`${workerUrl}/library`);
  await expect(page.getByRole('button', { name: 'More for sample' }).first()).toBeVisible();

  // Only what's private, unlisted or public: videos (by their playlist's level) and playlists.
  for (const [name, visibility] of [['Open one', 'public'], ['Link one', 'unlisted'], ['Quiet one', 'private']]) {
    const res = await page.request.post(`${workerUrl}/api/media`, { data: { link: `${mediaUrl}?v=${visibility}`, title: name, visibility } });
    expect(res.status()).toBe(201);
  }
  await page.reload();
  const more = (name: string) => page.getByRole('button', { name: `More for ${name}` });
  await expect(more('Open one')).toBeVisible();
  await page.getByLabel('Who can see it').selectOption('public');
  await expect(more('Open one')).toBeVisible();
  for (const name of ['Link one', 'Quiet one', 'sample']) await expect(more(name)).toHaveCount(0);
  await expect(page.getByText('No public playlists.')).toBeVisible();
  await page.getByLabel('Who can see it').selectOption('private');
  await expect(page.getByRole('link', { name: /Weekend/ }).first()).toBeVisible();
  await expect(more('Quiet one')).toBeVisible();
  await expect(more('Open one')).toHaveCount(0);
  // On a laptop, the admin's sidebar goes to Admin and to Storage.
  await page.setViewportSize({ width: 1440, height: 900 });
  const side = page.getByRole('navigation', { name: 'Menu' });
  await expect(side.getByRole('link', { name: 'Admin', exact: true })).toBeVisible();
  await side.getByRole('link', { name: 'Storage', exact: true }).click();
  await expect(page).toHaveURL(`${workerUrl}/admin/storage`);
  await page.goto(`${workerUrl}/library`);
  await page.getByLabel('Who can see it').selectOption('unlisted');
  await expect(more('Link one')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });

  await ctx2.close();
  expect(errors).toEqual([]);
});
