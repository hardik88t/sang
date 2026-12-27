// A connection can go silent without an error (a phone's network does it). The part of
// Sang that saves the film ahead then held the next piece for good: the player waited
// for that piece, and the room waited for the player.
// And a device with no space left can't save ahead: the film has to come in one long
// request then, since asking again for every 1 MB is too slow on a far-off network.
import { test, expect, chromium, type Browser, type Page } from '@playwright/test';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const MB = 1024 * 1024;
let tmp = '';
let base = '';
let server: ChildProcess;
let front: http.Server;
let browser: Browser;
let silent = true;
let silenced = 0;
let late = 0;                  // ms before each answer about the film, for Ravi
let asked: string[] = [];

const freePort = () => new Promise<number>((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });

// Sang answers only to names it knows, so it's asked by its own.
const local = (h: http.IncomingHttpHeaders, port: number) => ({ ...h, host: `127.0.0.1:${port}`, ...(h.origin ? { origin: `http://127.0.0.1:${port}` } : {}) });

test.beforeEach(async ({}, info) => {
  silenced = 0;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-silent-'));
  for (const d of ['films', 'converted', 'state']) fs.mkdirSync(path.join(tmp, d));
  // Noise, so the film is big: several pieces of 1 MB for every few seconds.
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=90:size=320x180:rate=24,noise=alls=60:allf=t', '-f', 'lavfi', '-i', 'sine=duration=90',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '4M', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', path.join(tmp, 'films', 'Test.mp4')], { stdio: 'ignore' });
  const port = await freePort();
  server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MOVIES_DIR: path.join(tmp, 'films'), SANG_DIR: path.join(tmp, 'converted'), SANG_SETTINGS_FILE: path.join(tmp, 'settings.json'), XDG_STATE_HOME: path.join(tmp, 'state') },
    stdio: 'ignore',
  });
  await expect.poll(() => fetch(`http://127.0.0.1:${port}/api/me`).then((r) => r.ok, () => false), { timeout: 15_000 }).toBe(true);

  // In front of Sang: Ravi's first long request for the film stops partway, and never ends.
  front = http.createServer(async (req, res) => {
    const slow = req.url!.startsWith('/media/') && /Ravi/.test(req.headers['user-agent'] || '');
    if (slow) { asked.push(req.headers.range || ''); await new Promise((r) => setTimeout(r, late)); }
    const up = http.request({ port, host: '127.0.0.1', path: req.url, method: req.method, headers: local(req.headers, port) }, (from) => {
      res.writeHead(from.statusCode!, from.headers);
      const long = slow && /^bytes=\d+-$/.test(req.headers.range || '');
      if (!long || !silent || silenced) { from.pipe(res); return; }
      silenced++;
      let sent = 0;
      from.on('data', (d: Buffer) => { if (sent < 1.5 * MB) { sent += d.length; res.write(d); } });
    });
    up.on('error', () => res.destroy());
    res.on('close', () => up.destroy());
    req.pipe(up);
  });
  front.on('upgrade', (req, socket, head) => {
    const up = net.connect(port, '127.0.0.1', () => {
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(local(req.headers, port)).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
      up.write(head);
      up.pipe(socket).pipe(up);
    });
    for (const s of [up, socket]) s.on('error', () => { up.destroy(); socket.destroy(); });
  });
  const at = await freePort();
  await new Promise<void>((ok) => { front.listen(at, '127.0.0.1', ok); });
  // Films are saved on a real address only, not on localhost.
  base = `http://sang.test:${at}`;
  const { channel, launchOptions } = info.project.use;
  browser = await chromium.launch({ ...launchOptions, channel, args: ['--host-resolver-rules=MAP sang.test 127.0.0.1', `--unsafely-treat-insecure-origin-as-secure=${base}`, '--no-proxy-server'] });
});
test.afterEach(async () => {
  await browser?.close();
  front?.closeAllConnections();
  front?.close();
  server?.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
});

const at = (p: Page) => p.locator('video').first().evaluate((v: HTMLVideoElement) => v.currentTime);

async function open(name: string) {
  const ctx = await browser.newContext({ userAgent: `Mozilla/5.0 Chrome ${name}` });
  const p = await ctx.newPage();
  await p.addInitScript((n) => { localStorage.setItem('wp-name', n); }, name);
  // Once to let the service worker in, which the film then plays through.
  await p.goto(`${base}/`);
  await expect.poll(() => p.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 15_000 }).toBe(true);
  await p.goto(`${base}/r/movie-night`);
  return p;
}
const play = async (p: Page) => {
  await p.getByRole('button', { name: 'Add videos', exact: true }).first().click();
  await p.getByRole('dialog').or(p.getByRole('region', { name: 'Add videos' })).getByRole('button', { name: 'Play', exact: true }).first().click();
};

test('a connection that goes silent doesn’t stop the film for good', async () => {
  test.setTimeout(90_000);
  const a = await open('Asha');
  const b = await open('Ravi');
  await b.mouse.click(5, 5);
  await play(a);

  // Ravi's film stops. Both are told, each in their own words.
  await expect(a.getByText('Waiting for Ravi…')).toBeVisible({ timeout: 20_000 });
  await expect(b.getByText('The film is loading on this device…')).toBeVisible();
  expect(silenced).toBe(1);

  // Then it carries on by itself, for both, in step.
  await expect.poll(() => at(b), { timeout: 40_000 }).toBeGreaterThan(12);
  expect(Math.abs(await at(a) - await at(b))).toBeLessThan(2);
  await expect(b.getByText('The film is loading on this device…')).toBeHidden();
});

test('a device with no space left plays from one long request', async () => {
  test.setTimeout(90_000);
  silent = false;
  late = 2500;
  const b = await open('Ravi');
  const cdp = await b.context().newCDPSession(b);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: base, quotaSize: 8 * MB });
  await b.mouse.click(5, 5);
  asked = [];
  await play(b);
  await expect.poll(() => at(b), { timeout: 60_000 }).toBeGreaterThan(30);
  // 30 seconds of this film are about 15 pieces: they weren't asked for one by one.
  expect(asked.length).toBeLessThan(12);
});
