// Watching solo: POST /api/play says what to load for a film or a link, with a
// room's rules but no room. And a room taken over from solo starts where solo was.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { linkOfKey } from '../sources.js';
import { Room } from '../worker/src/room.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const films = tmp('wp-solo-');
fs.writeFileSync(path.join(films, 'Local One.mp4'), 'x');
fs.writeFileSync(path.join(films, 'notes.txt'), 'x');
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
const MOON = 'moon'.padEnd(28, '0');
// Drive and a video's own site, as stand-ins.
const site = http.createServer((req, res) => {
  if (req.url.startsWith(`/files/${MOON}`)) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ name: 'Moon Walk.mp4', mimeType: 'video/mp4', size: '10', md5Checksum: 'abc' })); }
  if (req.url === '/Clip.mp4') { res.writeHead(206, { 'Content-Type': 'video/mp4' }); return res.end('x'); }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end('{}');
});
let proc, at;
before(async () => {
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  at = `http://127.0.0.1:${site.address().port}`;
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', MOVIES_DIR: films, SANG_DIR: tmp('wp-solo-sang-'), XDG_STATE_HOME: tmp('wp-solo-state-'), SANG_SETTINGS_FILE: path.join(tmp('wp-solo-conf-'), 'settings.json'), SANG_DRIVE_KEY: 'test-key', SANG_DRIVE_API: at, SANG_ALLOW_LOCAL_LINKS: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
});
after(() => { proc.kill(); site.close(); fs.rmSync(films, { recursive: true, force: true }); });

const play = async (body) => {
  const res = await fetch(`${base}/api/play`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, ...await res.json() };
};

test('on the PC: a film, a Drive video and a link, with no room made', async () => {
  const rooms = async () => (await (await fetch(`${base}/api/rooms`)).json()).rooms;
  const had = await rooms();
  const film = await play({ movie: 'Local One.mp4' });
  assert.deepEqual([film.status, film.movie, film.media.src, film.media.title], [200, 'Local One.mp4', '/media/Local%20One.mp4', 'Local One']);
  const gd = await play({ movie: `drive:${MOON}` });
  assert.deepEqual([gd.status, gd.movie, gd.media.kind, gd.media.title], [200, `drive:${MOON}`, 'drive', 'Moon Walk']);
  const link = await play({ link: `${at}/Clip.mp4`, title: 'Our clip' });
  assert.equal(link.status, 200);
  assert.match(link.media.src, /^\/link\/[\w-]+\/main$/);
  assert.equal(link.media.title, 'Our clip');
  assert.equal((await fetch(base + link.media.src)).status, 206);
  assert.deepEqual(await rooms(), had);
});

test('on the PC: a Drive video can be downloaded ahead', async () => {
  const { media } = await (await fetch(`${base}/api/film?movie=drive:${MOON}`)).json();
  assert.deepEqual([media.size, media.version], [10, 'drive:abc']);
});

test('on the PC: nothing outside the library folders, and nothing that isn’t a video', async () => {
  for (const movie of ['../secret.mp4', 'notes.txt', 'Gone.mp4', '/etc/passwd', '', 'link:nope']) {
    const r = await play({ movie });
    assert.equal(r.status, 404, movie);
    assert.equal(r.media, undefined);
  }
  assert.equal((await play({ link: `${at}/Gone.mp4` })).status, 400);
});

test('on the PC: a place in a film is kept, a link that will expire isn’t', async () => {
  const post = (movie) => fetch(`${base}/api/progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ movie, pos: 40 }) });
  await post('Local One.mp4');
  await post('link:abc');
  const { recent } = await (await fetch(`${base}/api/movies`)).json();
  assert.deepEqual(recent.map((r) => [r.movie, r.pos]), [['Local One.mp4', 40]]);
});

test('on the PC: videos marked as watched, until they’re played again', async () => {
  const post = (p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const progress = async () => (await (await fetch(`${base}/api/movies`)).json()).progress;
  const videos = [{ movie: 'Local One.mp4' }, { movie: `yt:${YT}` }];
  assert.equal((await post('/api/progress/watched', { videos })).status, 400);
  await post('/api/progress/watched', { videos, watched: true });
  assert.deepEqual(await progress(), { 'Local One.mp4': [1, 1], [`yt:${YT}`]: [1, 1] });
  await post('/api/progress', { movie: 'Local One.mp4', pos: 40, duration: 100 });
  assert.deepEqual((await progress())['Local One.mp4'], [40, 100]);
  await post('/api/progress/watched', { videos, watched: false });
  assert.deepEqual(await progress(), { 'Local One.mp4': [0, 100] });
});

test('on the PC: a room taken over from solo starts at that second, paused if it was', async () => {
  const room = await (await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Porch' }) })).json();
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room.id}`);
  let state;
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'state') state = m; });
  await new Promise((r) => ws.once('open', r));
  const until = async (ok) => { for (let i = 0; i < 100 && !(state && ok(state)); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(ok(state), JSON.stringify(state)); };
  ws.send(JSON.stringify({ type: 'hello', name: 'Ann' }));
  ws.send(JSON.stringify({ type: 'link', url: `https://drive.google.com/file/d/${MOON}/view`, pos: 95, play: false }));
  await until((s) => s.movie === `drive:${MOON}`);
  assert.deepEqual([state.pos, state.playing], [95, false]);
  ws.send(JSON.stringify({ type: 'link', url: `${at}/Clip.mp4`, pos: 12, play: true }));
  await until((s) => s.movie?.startsWith('link:'));
  assert.equal(state.playing, true);
  assert.ok(state.pos >= 12 && state.pos < 14);
  ws.close();
});

test('the link of a film’s key', () => {
  assert.equal(linkOfKey('drive:abc'), 'https://drive.google.com/file/d/abc/view');
  assert.equal(linkOfKey('yt:abcdefghij1'), 'https://www.youtube.com/watch?v=abcdefghij1');
  assert.equal(linkOfKey('url:https://a.example/v.mp4?x=1:2'), 'https://a.example/v.mp4?x=1:2');
  for (const k of ['Movies/a.mp4', 'link:abc', '', null]) assert.equal(linkOfKey(k), null);
});

// ------------------------------------------------------------ hosted
const sqlite = await import('node:sqlite').catch(() => null);
const skip = { skip: !sqlite && 'needs node:sqlite (Node 22+)' };
const YT = 'abcdefghij1';

test('hosted: only signed in, any link a room would play, kept in that account’s own Library', skip, async (t) => {
  const worker = (await import('../worker/src/index.js')).default;
  const { startSession } = await import('../worker/src/auth.js');
  const db = new sqlite.DatabaseSync(':memory:');
  const dir = path.join(root, 'worker', 'migrations');
  for (const f of fs.readdirSync(dir).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  db.exec("INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES (1, 'boss', 'h', 's', 1, 'admin', 0), (2, 'asha', 'h', 's', 1, 'user', 0), (3, 'ben', 'h', 's', 1, 'user', 0)");
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a), first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }), run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  const env = { DB: { prepare: (sql) => stmt(sql) }, SANG_PUBLIC_URL: 'https://sang.example', SANG_DRIVE_KEY: 'k', ROOMS: { idFromName: (n) => n, get: () => { throw new Error('no room may be asked'); } } };
  const [boss, asha, ben] = await Promise.all([1, 2, 3].map(async (id) => `sang_session=${await startSession(env, id)}`));
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (u) => {
    const to = new URL(u.url || u);
    if (to.hostname.endsWith('youtube.com')) return Response.json({ title: 'Moon landing' });
    if (to.hostname.endsWith('googleapis.com')) return Response.json({ name: 'Moon Walk.mkv', mimeType: 'video/x-matroska', size: '10', md5Checksum: 'abc' });
    if (to.pathname === '/page') return new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
    return new Response('x', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
  };
  const ask = async (cookie, body) => {
    const res = await worker.fetch(new Request('https://sang.example/api/play', { method: 'POST', headers: { ...(cookie ? { cookie } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, { waitUntil() {} });
    return { status: res.status, ...await res.json() };
  };
  const library = async (cookie) => (await (await worker.fetch(new Request('https://sang.example/api/libraries', { headers: { cookie } }), env, { waitUntil() {} })).json()).media.map((m) => m.name).sort();

  assert.equal((await ask('', { movie: `yt:${YT}` })).status, 401);
  const yt = await ask(asha, { movie: `yt:${YT}` });
  assert.deepEqual([yt.status, yt.movie, yt.media.kind, yt.media.videoId, yt.media.title], [200, `yt:${YT}`, 'youtube', YT, 'Moon landing']);
  const gd = await ask(asha, { link: `https://drive.google.com/file/d/${MOON}/view` });
  assert.deepEqual([gd.movie, gd.media.prepare, gd.media.version], [`drive:${MOON}`, true, 'drive:abc']);
  const link = await ask(asha, { movie: 'url:https://cdn.example/Clip.mp4', title: 'Our clip' });
  assert.deepEqual([link.movie, link.media.kind, link.media.src, link.media.title], ['url:https://cdn.example/Clip.mp4', 'direct', 'https://cdn.example/Clip.mp4', 'Our clip']);
  assert.equal((await ask(asha, { link: 'https://cdn.example/page' })).status, 400);
  assert.equal((await ask(asha, { link: 'http://cdn.example/Clip.mp4' })).status, 400);
  assert.equal((await ask(asha, { movie: 'Movies/a.mp4' })).status, 404);
  assert.deepEqual(await library(asha), ['Moon Walk', 'Moon landing', 'Our clip']);
  assert.deepEqual([await library(ben), await library(boss)], [[], []]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 0);

  // Taken into a hosted room: the same second, and paused stays paused.
  const store = new Map();
  const room = new Room({ storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); } }, waitUntil() {} }, env);
  await room.load('r1', 'R1');
  const ws = { send() {}, close() {} };
  room.room.clients.set(ws, { id: 1, name: 'asha', account: 'asha', voice: false, call: null });
  for (const url of [`https://youtu.be/${YT}`, `https://drive.google.com/file/d/${MOON}/view`, 'https://cdn.example/Clip.mp4']) {
    await room.webSocketMessage(ws, JSON.stringify({ type: 'link', url, pos: 95, play: false }));
    assert.deepEqual([room.room.pos, room.room.playing], [95, false], url);
    await room.webSocketMessage(ws, JSON.stringify({ type: 'link', url, pos: 30 }));
    assert.equal(room.room.playing, true, url);
  }
});
