import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { adminToken } from '../auth.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-conv-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
let proc;
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-state-'));
// Converted copies go to their own folder (SANG_DIR), one folder per library folder.
const sang = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sang-'));
const copies = path.join(sang, path.basename(dir));
const copyKey = (rel) => `@sang/${path.basename(dir)}/${rel}`;

// An MKV a browser can't play: MPEG-4 Part 2 video, AC3 5.1 audio, SRT subtitles.
function makeMkv(file, seconds) {
  const srt = path.join(dir, 'sub.srt');
  fs.writeFileSync(srt, '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=24:duration=${seconds}`,
    '-f', 'lavfi', '-i', `sine=duration=${seconds}`, '-i', srt,
    '-map', '0', '-map', '1', '-map', '2', '-c:v', 'mpeg4', '-c:a', 'ac3', '-ac', '6', '-c:s', 'srt', file]);
  fs.rmSync(srt);
}

// An MKV with HEVC video (low bitrate, like a typical x265 release) and AAC 5.1.
function makeHevc(file, seconds) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=24:duration=${seconds}`,
    '-f', 'lavfi', '-i', `sine=duration=${seconds}`, '-map', '0', '-map', '1',
    '-c:v', 'libx265', '-x265-params', 'log-level=error', '-b:v', '150k', '-c:a', 'aac', '-ac', '6', '-b:a', '96k', file]);
}

before(async () => {
  fs.mkdirSync(path.join(dir, 'Show'));
  fs.mkdirSync(path.join(dir, 'Hevc'));
  makeHevc(path.join(dir, 'Hevc', 'Kept.mkv'), 8);
  fs.copyFileSync(path.join(dir, 'Hevc', 'Kept.mkv'), path.join(dir, 'Hevc', 'Encoded.mkv'));
  makeMkv(path.join(dir, 'Show', 'Ep 1.mkv'), 6);
  // Ten minutes: the same half minute over and over.
  makeMkv(path.join(sang, 'half.mkv'), 30);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-stream_loop', '19', '-i', path.join(sang, 'half.mkv'), '-map', '0', '-c', 'copy', path.join(dir, 'Long.mkv')]);
  fs.rmSync(path.join(sang, 'half.mkv'));
  await startServer();
});

async function startServer() {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: sang, MOVIES_DIR: dir, XDG_STATE_HOME: state, SANG_SETTINGS_FILE: path.join(state, 'settings.json'), WATCH_PARTY_ENCODER: 'libx264' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
}

after(() => {
  proc.kill();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(state, { recursive: true, force: true });
  fs.rmSync(sang, { recursive: true, force: true });
});

async function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`);
  const msgs = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  await new Promise((r) => ws.once('open', r));
  const c = {
    msgs,
    send: (m) => ws.send(JSON.stringify(m)),
    next: (pred, ms = 30000) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timed out')), ms);
      waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    }),
    close: () => ws.close(),
  };
  c.send({ type: 'hello', name: 'A' });
  await c.next((m) => m.type === 'welcome');
  return c;
}

const list = async () => (await (await fetch(`${base}/api/movies`)).json()).movies;

test('MKVs are listed as not playable, with the reason', async () => {
  const ep = (await list()).find((m) => m.path === 'Show/Ep 1.mkv');
  assert.equal(ep.playable, false);
  assert.match(ep.reason, /MPEG4/);
  assert.match(ep.reason, /AC3/);
  assert.ok(ep.duration > 5);
});

test('Convert makes a playable MP4 and a .vtt in SANG_DIR, apart from the original, with progress', async () => {
  const a = await client();
  const before = fs.statSync(path.join(dir, 'Show', 'Ep 1.mkv'));
  a.send({ type: 'convert', path: 'Show/Ep 1.mkv' });
  await a.next((m) => m.type === 'convert' && m.state === 'running');
  await a.next((m) => m.type === 'library');
  assert.ok(a.msgs.some((m) => m.type === 'convert' && m.state === 'done' && m.pct === 100));

  const after = fs.statSync(path.join(dir, 'Show', 'Ep 1.mkv'));
  assert.equal(after.size, before.size, 'original kept as it was');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'Show')).sort(), ['Ep 1.mkv'], 'nothing added beside the original');
  assert.deepEqual(fs.readdirSync(path.join(copies, 'Show')).sort(), ['Ep 1.mp4', 'Ep 1.vtt']);
  const codecs = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,channels', '-of', 'csv=p=0', path.join(copies, 'Show', 'Ep 1.mp4')]).toString();
  assert.match(codecs, /h264/);
  assert.match(codecs, /aac,2/);

  const movies = await list();
  assert.equal(movies.find((m) => m.path === 'Show/Ep 1.mkv').convertedTo, copyKey('Show/Ep 1.mp4'));
  const mp4 = movies.find((m) => m.path === copyKey('Show/Ep 1.mp4'));
  assert.equal(mp4.playable, true);
  assert.equal(mp4.subtitles, copyKey('Show/Ep 1.vtt'));
  const served = await fetch(`${base}/media/${copyKey('Show/Ep 1.mp4').split('/').map(encodeURIComponent).join('/')}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'video/mp4');
  a.close();
});

test('a conversion can be cancelled, leaving no partial file', async () => {
  const a = await client();
  a.send({ type: 'convert', path: 'Long.mkv' });
  const run = await a.next((m) => m.type === 'convert' && m.path === 'Long.mkv' && m.state === 'running' && m.pct > 0);
  assert.ok(run.pct < 100);
  const listed = (await list()).find((m) => m.path === 'Long.mkv');
  assert.equal(listed.job.state, 'running', 'progress shows in the list for someone opening it now');
  a.send({ type: 'cancel-convert', path: 'Long.mkv' });
  await a.next((m) => m.type === 'convert' && m.path === 'Long.mkv' && m.state === 'none');
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('.') || f.startsWith('Long')), ['Long.mkv']);
  assert.deepEqual(fs.existsSync(copies) ? fs.readdirSync(copies).filter((f) => f.includes('Long')) : [], [], 'no partial copy left in SANG_DIR');
  a.close();
});

test('converting something outside the folder is refused', async () => {
  const a = await client();
  a.send({ type: 'convert', path: '../../etc/passwd' });
  const err = await a.next((m) => m.type === 'error');
  assert.match(err.text, /not in the library/);
  a.close();
});

test('a conversion carries on after the server restarts', async () => {
  const a = await client();
  a.send({ type: 'convert', path: 'Long.mkv' });
  await a.next((m) => m.type === 'convert' && m.path === 'Long.mkv' && m.state === 'running' && m.pct > 0);
  a.close();
  const exited = new Promise((r) => proc.once('exit', r));
  proc.kill();
  await exited;

  await startServer();
  const b = await client();
  const again = await b.next((m) => m.type === 'convert' && m.path === 'Long.mkv' && m.state === 'running' && m.pct > 0);
  assert.ok(again.pct < 100);
  assert.equal((await list()).find((m) => m.path === 'Long.mkv').job.state, 'running');
  b.send({ type: 'cancel-convert', path: 'Long.mkv' });
  await b.next((m) => m.type === 'convert' && m.path === 'Long.mkv' && m.state === 'none');
  // The queue file is written just after the message goes out.
  const queueFile = path.join(state, 'watch-party', 'convert-queue.json');
  for (let i = 0; i < 40 && fs.readFileSync(queueFile, 'utf8') !== '[]'; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(JSON.parse(fs.readFileSync(queueFile, 'utf8')), []);
  b.close();
});

const probeOut = (file) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,codec_tag_string,channels', '-of', 'csv=p=0', file]).toString();

test('HEVC a browser can play is copied, keeping its quality and size', async () => {
  const a = await client();
  a.send({ type: 'convert', path: 'Hevc/Kept.mkv', keep: true });
  await a.next((m) => m.type === 'convert' && m.path === 'Hevc/Kept.mkv' && m.state === 'done');
  const src = fs.statSync(path.join(dir, 'Hevc', 'Kept.mkv')).size;
  const out = fs.statSync(path.join(copies, 'Hevc', 'Kept.mp4')).size;
  const codecs = probeOut(path.join(copies, 'Hevc', 'Kept.mp4'));
  assert.match(codecs, /hevc,hvc1/, 'video copied, tagged for browsers');
  assert.match(codecs, /aac,mp4a,6/, 'sound copied as it was');
  assert.ok(out < src * 1.05, `about the original's size (${out} vs ${src})`);
  a.close();
});

test('re-encoding never comes out bigger than the original', async () => {
  const a = await client();
  a.send({ type: 'convert', path: 'Hevc/Encoded.mkv', keep: false });
  const end = await a.next((m) => m.type === 'convert' && m.path === 'Hevc/Encoded.mkv' && ['done', 'failed'].includes(m.state), 60000);
  assert.equal(end.state, 'done', end.error);
  const src = fs.statSync(path.join(dir, 'Hevc', 'Encoded.mkv')).size;
  const out = fs.statSync(path.join(copies, 'Hevc', 'Encoded.mp4')).size;
  assert.match(probeOut(path.join(copies, 'Hevc', 'Encoded.mp4')), /h264/);
  assert.ok(out <= src * 1.15, `no bigger than the original (${out} vs ${src})`);
  a.close();
});

test('folders: only the PC adds them (admin API); a page can only pick among them', async () => {
  const extra = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-extra-'));
  makeMkv(path.join(extra, 'Other.mkv'), 3);
  const secret = fs.readFileSync(path.join(state, 'watch-party', 'secret'));
  const admin = { 'X-Sang-Admin': adminToken(secret), 'Content-Type': 'application/json' };
  const folders = (body, headers = admin) => fetch(`${base}/api/admin/folders`, { method: 'POST', headers, body: JSON.stringify(body) });
  const a = await client();

  // A page can't look around the PC or change the folders.
  a.send({ type: 'browse', path: path.dirname(extra) });
  a.send({ type: 'add-folder', path: extra });
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!a.msgs.some((m) => m.type === 'browse' || m.type === 'library'), 'browse and add-folder do nothing');
  assert.equal((await folders({ add: extra }, { 'Content-Type': 'application/json' })).status, 403, 'not without the admin token');
  // Nor reach a file outside the library folders by its path.
  assert.equal((await fetch(`${base}/media/${encodeURIComponent('../' + path.basename(extra) + '/Other.mkv')}`)).status, 404);
  assert.equal((await fetch(`${base}/media/@nope/Other.mkv`)).status, 404);

  const already = await folders({ add: dir });
  assert.equal(already.status, 400);
  assert.match((await already.json()).error, /already in the library/);
  let lib = a.next((m) => m.type === 'library');
  const added = await folders({ add: extra });
  assert.equal(added.status, 200);
  await lib;
  const f = (await added.json()).folders.find((x) => x.dir === extra);
  assert.ok(f, 'listed among the folders');
  const key = `@${f.id}/Other.mkv`;
  assert.ok((await list()).some((m) => m.path === key));
  a.send({ type: 'convert', path: key, keep: true });
  await a.next((m) => m.type === 'convert' && m.path === key && m.state === 'done');
  assert.ok(fs.existsSync(path.join(sang, path.basename(extra), 'Other.mp4')));
  assert.deepEqual(fs.readdirSync(extra), ['Other.mkv']);
  lib = a.next((m) => m.type === 'library');
  assert.equal((await folders({ remove: f.id })).status, 200);
  await lib;
  assert.ok(!(await list()).some((m) => m.path === key));
  assert.equal((await fetch(`${base}/media/${encodeURIComponent(key)}`)).status, 404, 'gone with its folder');
  a.close();
  fs.rmSync(extra, { recursive: true, force: true });
});
