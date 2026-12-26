// Playing on a TV, with a stand-in for Google's script: its "TV" is a video
// element that fetches the address it's given, and is slow to do as it's told.
// Asha sends the film to the TV; Ravi is in the same room on his own screen.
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
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-cast-'));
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

function standIn() {
  const LATE = 700;
  const listeners: Array<() => void> = [];
  const tv = document.createElement('video');
  tv.muted = true;
  let state = 'IDLE';
  let idleReason: string | null = null;
  let media: any = null;
  let session: any = null;
  let volume = 0.3;
  tv.onplaying = () => { state = 'PLAYING'; };
  tv.onpause = () => { if (!tv.ended) state = 'PAUSED'; };
  tv.onwaiting = () => { state = 'BUFFERING'; };
  tv.onended = () => { state = 'IDLE'; idleReason = 'FINISHED'; };
  const slowly = (fn: () => void, ok?: () => void) => setTimeout(() => { fn(); ok?.(); }, LATE);
  const now = {
    get playerState() { return state; }, get idleReason() { return idleReason; }, get playbackRate() { return tv.playbackRate; }, mediaSessionId: 1,
    get media() { return { ...media, duration: tv.duration || null }; },
    getEstimatedTime: () => tv.currentTime,
    play: (_: null, ok: () => void) => slowly(() => { void tv.play(); }, ok),
    pause: (_: null, ok: () => void) => slowly(() => tv.pause(), ok),
    stop: (_: null, ok: () => void) => { tv.pause(); state = 'IDLE'; idleReason = 'CANCELLED'; ok(); },
    seek: (r: any, ok: () => void) => slowly(() => { tv.currentTime = r.currentTime; }, ok),
  };
  const newSession = () => ({
    getMediaSession: () => (media ? now : null),
    getCastDevice: () => ({ friendlyName: 'Living room TV' }),
    loadMedia: (req: any) => new Promise((ok, bad) => {
      media = req.media; state = 'BUFFERING'; idleReason = null;
      tv.src = media.contentId;
      tv.onerror = () => { state = 'IDLE'; idleReason = 'ERROR'; bad('load_media_failed'); };
      tv.onloadeddata = () => { tv.currentTime = req.currentTime; state = 'PAUSED'; if (req.autoplay) void tv.play(); ok(null); };
    }),
    sendMessage: async (_: string, m: any) => { if (m.type === 'SET_PLAYBACK_RATE') tv.playbackRate = m.playbackRate; },
    getVolume: () => volume, isMute: () => false, setVolume: async (v: number) => { volume = v; }, setMute: async () => {},
    endSession: () => { tv.pause(); session = null; media = null; listeners.forEach((f) => f()); },
  });
  const context = {
    setOptions() {}, addEventListener: (_: string, f: () => void) => { listeners.push(f); },
    getCastState: () => (session ? 'CONNECTED' : 'NOT_CONNECTED'), getCurrentSession: () => session,
    requestSession: async () => { session = newSession(); listeners.forEach((f) => f()); },
  };
  const w = window as any;
  w.tv = tv;
  w.tvVolume = () => volume;
  w.cast = { framework: { CastContext: { getInstance: () => context }, CastContextEventType: { CAST_STATE_CHANGED: 'a', SESSION_STATE_CHANGED: 'b' } } };
  w.chrome = { ...w.chrome, cast: { AutoJoinPolicy: { TAB_AND_ORIGIN_SCOPED: 'tab' }, media: {
    DEFAULT_MEDIA_RECEIVER_APP_ID: 'X', StreamType: { BUFFERED: 'B' },
    MediaInfo: function (this: any, id: string, type: string) { this.contentId = id; this.contentType = type; },
    GenericMediaMetadata: function () {}, LoadRequest: function (this: any, info: any) { this.media = info; }, SeekRequest: function () {},
  } } };
  w.__onGCastApiAvailable(true);
}

const FILM = '/copies/00112233445566aa/aabb/film.mp4';
const film = (p: Page) => p.locator('video').first();
const at = (p: Page) => film(p).evaluate((v: HTMLVideoElement) => v.currentTime);
const tvAt = (p: Page) => p.evaluate(() => (window as any).tv.currentTime as number);
const tvPaused = (p: Page) => p.evaluate(() => (window as any).tv.paused as boolean);

test('the film plays on the TV, in time with the room, and comes back', async ({ browser }) => {
  const open = async (name: string, hosted: boolean) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.addInitScript((n) => { localStorage.setItem('wp-name', n); (window as any).PresentationRequest ??= class {}; }, name);
    if (hosted) {
      // What the hosted Sang says that this PC's doesn't: an account, and a copy's address.
      await p.route('**/api/me', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), hosted: true, user: { name, admin: false } } }); });
      await p.route('**/cast_sender.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `(${standIn})()`.replace(/__name\([^)]*\);?/g, '') }));
      await p.route('**/api/cast', (r) => { expect(r.request().postDataJSON()).toEqual({ src: FILM }); return r.fulfill({ json: { url: `${base}/media/Test.mp4`, type: 'video/mp4' } }); });
      await p.route(`**${FILM}*`, (r) => r.continue({ url: `${base}/media/Test.mp4` }));
      await p.routeWebSocket(/\/ws/, (ws) => {
        const up = ws.connectToServer();
        up.onMessage((m) => { const d = JSON.parse(String(m)); if (d.type === 'state' && d.movie) d.media = { ...d.media, kind: 'direct', title: 'Test', src: FILM }; ws.send(JSON.stringify(d)); });
      });
    }
    await p.goto(`${base}/r/movie-night`);
    return p;
  };
  const b = await open('Ravi', false);
  await b.getByRole('button', { name: 'Add videos', exact: true }).first().click();
  await b.getByRole('dialog').or(b.getByRole('region', { name: 'Add videos' })).getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect.poll(() => at(b), { timeout: 10_000 }).toBeGreaterThan(1);

  const a = await open('Asha', true);
  await a.mouse.click(5, 5);
  const wake = async () => { await film(a).locator('..').hover({ force: true }); };
  await wake();
  await a.getByRole('button', { name: 'Play on a TV' }).click();
  await expect(a.getByText('Playing on Living room TV')).toBeVisible();
  if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/cast-${test.info().project.name}.png` });
  const together = () => expect.poll(async () => Math.abs(await tvAt(a) - await at(b)), { timeout: 20_000 }).toBeLessThan(1.7);
  await expect.poll(() => tvPaused(a), { timeout: 10_000 }).toBe(false);
  await together();
  expect(await film(a).evaluate((v: HTMLVideoElement) => v.getAttribute('src'))).toBeNull();     // not here too
  expect(await a.evaluate(() => (window as any).tvVolume())).toBe(0.3);                          // no louder than it was

  // Someone else pauses, jumps and plays: the TV does too.
  await b.keyboard.press('k');
  await expect.poll(() => tvPaused(a), { timeout: 5000 }).toBe(true);
  await b.keyboard.press('k');
  for (let i = 0; i < 4; i++) await b.keyboard.press('l');
  await together();
  await expect.poll(() => tvPaused(a), { timeout: 5000 }).toBe(false);

  // The TV's own remote pauses everyone.
  await a.waitForTimeout(6000);
  await a.evaluate(() => (window as any).tv.pause());
  await expect.poll(() => film(b).evaluate((v: HTMLVideoElement) => v.paused), { timeout: 5000 }).toBe(true);
  await b.keyboard.press('k');
  await expect.poll(() => tvPaused(a), { timeout: 8000 }).toBe(false);

  // Back on this screen, at the room's second.
  await a.getByRole('button', { name: 'Play here' }).click();
  await expect.poll(async () => Math.abs(await at(a) - await at(b)), { timeout: 15_000 }).toBeLessThan(1.7);
  expect(await tvPaused(a)).toBe(true);
});
