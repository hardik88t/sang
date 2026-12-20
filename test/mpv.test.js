// mpv as a viewer: runs the real bridge and a headless mpv against a real server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-mpv-'));
const sang = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sang-'));
const run = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-mpv-run-'));
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-state-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
const haveMpv = (() => { try { execFileSync('mpv', ['--version']); return true; } catch { return false; } })();
let server, bridge;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await sleep(100);
  }
}

before(async () => {
  if (!haveMpv) return;
  // An MKV browsers can't play, and its converted MP4 beside it.
  const mk = (file, codec) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=60',
    '-f', 'lavfi', '-i', 'sine=duration=60', ...codec, file]);
  mk(path.join(dir, 'Film.mkv'), ['-c:v', 'mpeg4', '-c:a', 'ac3']);
  fs.mkdirSync(path.join(sang, path.basename(dir)), { recursive: true });
  mk(path.join(sang, path.basename(dir), 'Film.mp4'), ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac']);
  server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: sang, MOVIES_DIR: dir, XDG_STATE_HOME: state, SANG_SETTINGS_FILE: path.join(state, 'settings.json') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => server.stdout.once('data', resolve));
});

after(() => {
  bridge?.kill();
  server?.kill();
  for (const d of [dir, run, state]) fs.rmSync(d, { recursive: true, force: true });
});

async function client(name) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`);
  let last = null;
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'state') last = m; });
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'hello', name }));
  return { send: (m) => ws.send(JSON.stringify(m)), state: () => last, close: () => ws.close() };
}

// Our own line to the bridge's mpv, to act as the person at the PC.
async function mpvControl(pid) {
  const sock = path.join(run, `watch-party-mpv-${pid}.sock`);
  await until(() => fs.existsSync(sock));
  const c = await new Promise((resolve, reject) => { const s = net.connect(sock, () => resolve(s)); s.once('error', reject); });
  let buf = '', id = 0;
  const waits = new Map();
  c.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const m = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      if (m.request_id && waits.has(m.request_id)) { waits.get(m.request_id)(m); waits.delete(m.request_id); }
    }
  });
  const cmd = (...command) => new Promise((resolve) => {
    const request_id = ++id;
    waits.set(request_id, resolve);
    c.write(JSON.stringify({ command, request_id }) + '\n');
  });
  return { cmd, get: async (p) => (await cmd('get_property', p)).data, close: () => c.destroy() };
}

test('mpv joins the party: its play, pause and seek reach everyone, and theirs move mpv', { skip: !haveMpv && 'mpv not installed' }, async () => {
  const phone = await client('Phone');
  bridge = spawn(process.execPath, ['mpv-sync.js', '--url', base, '--name', 'PC', '--movies', dir, path.join(dir, 'Film.mkv'),
    '--', '--vo=null', '--ao=null', '--force-window=no'], {
    cwd: root, env: { ...process.env, XDG_RUNTIME_DIR: run, XDG_STATE_HOME: state, SANG_SETTINGS_FILE: path.join(state, 'settings.json') }, stdio: ['ignore', 'inherit', 'inherit'],
  });
  const mpv = await mpvControl(bridge.pid);

  // Opening the MKV picks its converted MP4 for the room; mpv plays the MKV itself.
  await until(() => phone.state()?.movie === `@sang/${path.basename(dir)}/Film.mp4` && phone.state().users.some((u) => u.name === 'PC'));
  await until(async () => (await mpv.get('path')) === path.join(dir, 'Film.mkv'));
  await until(() => phone.state().waiting.length === 0);

  // The phone presses play: mpv starts, in step.
  phone.send({ type: 'play', pos: 0 });
  await until(async () => (await mpv.get('pause')) === false);
  await sleep(1500);
  const pos1 = await mpv.get('time-pos');
  assert.ok(pos1 > 0.5 && pos1 < 3.5, `mpv playing near the room: ${pos1}`);

  // The phone seeks: mpv follows.
  phone.send({ type: 'seek', pos: 30 });
  await until(async () => Math.abs((await mpv.get('time-pos')) - 30) < 1.5);

  // Pause in mpv: the room pauses.
  await mpv.cmd('set_property', 'pause', true);
  await until(() => phone.state().playing === false);
  const paused = phone.state().pos;
  assert.ok(Math.abs(paused - 30) < 3, `paused where mpv was: ${paused}`);

  // Seek in mpv: the room goes there.
  await mpv.cmd('seek', 10, 'absolute');
  await until(() => Math.abs(phone.state().pos - 10) < 1);

  // Play in mpv: the room plays.
  await mpv.cmd('set_property', 'pause', false);
  await until(() => phone.state().playing === true);

  // The phone pauses: mpv pauses too.
  phone.send({ type: 'pause' });
  await until(async () => (await mpv.get('pause')) === true);

  mpv.close();
  phone.close();
});
