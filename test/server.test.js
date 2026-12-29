import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-test-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
let proc;

fs.mkdirSync(path.join(dir, 'Series'));
fs.writeFileSync(path.join(dir, 'Movie One.mp4'), Buffer.from('0123456789'.repeat(100)));
fs.writeFileSync(path.join(dir, 'Movie One.vtt'), 'WEBVTT\n');
fs.writeFileSync(path.join(dir, 'Series', 'ep 2.mkv'), 'x');
fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
fs.writeFileSync(path.join(dir, 'Twin.mp4'), 'x');
fs.writeFileSync(path.join(dir, 'Twin.vtt'), 'WEBVTT English\n');
fs.writeFileSync(path.join(dir, 'Twin.Hindi.vtt'), 'WEBVTT\n');
fs.writeFileSync(path.join(dir, 'Twin.Tamil.m4a'), 'x');

before(async () => {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sang-')), MOVIES_DIR: dir, SANG_PING_MS: '100', SANG_DROP_PAUSE_MS: '700', XDG_STATE_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'wp-state-')), SANG_SETTINGS_FILE: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wp-conf-')), 'settings.json') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
});

after(() => {
  proc.kill();
  fs.rmSync(dir, { recursive: true, force: true });
});

// A test client that remembers every message and can wait for one.
async function client(name) {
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
    ws,
    msgs,
    send: (m) => ws.send(JSON.stringify(m)),
    next: (pred, ms = 2000) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timed out waiting for message')), ms);
      waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    }),
    close: () => ws.close(1001),           // as a browser does when the page closes
    drop: () => ws.terminate(),            // the network goes: no goodbye
  };
  c.send({ type: 'hello', name });
  await c.next((m) => m.type === 'welcome');
  return c;
}

const isState = (pred) => (m) => m.type === 'state' && pred(m);

test('lists movies with subtitles, skipping non-video files', async () => {
  const { movies } = await (await fetch(`${base}/api/movies`)).json();
  assert.deepEqual(movies.map((m) => m.path), ['Movie One.mp4', 'Series/ep 2.mkv', 'Twin.mp4']);
  assert.equal(movies[0].subtitles, 'Movie One.vtt');
  assert.equal(movies[0].playable, true);
  assert.equal(movies[1].playable, false);
});

test('serves byte ranges for seeking', async () => {
  const url = `${base}/media/${encodeURIComponent('Movie One.mp4')}`;
  const full = await fetch(url);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('accept-ranges'), 'bytes');
  assert.equal((await full.arrayBuffer()).byteLength, 1000);

  const part = await fetch(url, { headers: { Range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 10-19/1000');
  assert.equal(await part.text(), '0123456789');

  const open = await fetch(url, { headers: { Range: 'bytes=995-' } });
  assert.equal(open.headers.get('content-range'), 'bytes 995-999/1000');

  const suffix = await fetch(url, { headers: { Range: 'bytes=-3' } });
  assert.equal(await suffix.text(), '789');

  const bad = await fetch(url, { headers: { Range: 'bytes=5000-' } });
  assert.equal(bad.status, 416);

  // Every answer names the same version of the file, so a phone saving it in
  // pieces can tell if it was replaced.
  assert.match(full.headers.get('etag'), /^"[0-9a-f]+-[0-9a-f]+"$/);
  assert.equal(part.headers.get('etag'), full.headers.get('etag'));
});

test('one click in the Library opens and plays', async () => {
  const a = await client('Clicker');
  a.send({ type: 'hello', name: 'Clicker' });
  a.send({ type: 'select', movie: 'Twin.mp4', play: true });
  const s = await a.next(isState((m) => m.movie === 'Twin.mp4'));
  assert.equal(s.playing, true);
  a.send({ type: 'select', movie: 'Movie One.mp4' });
  assert.equal((await a.next(isState((m) => m.movie === 'Movie One.mp4'))).playing, false);
  a.close();
});

test('a dropped connection pauses the room only if they stay gone', async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = await client('Stayer');
  a.send({ type: 'select', movie: 'Twin.mp4', play: true });
  await a.next(isState((m) => m.movie === 'Twin.mp4' && m.playing));

  // Back within the time: nothing pauses.
  let b = await client('Dropper');
  b.drop();
  await sleep(300);
  b = await client('Dropper');
  await sleep(900);
  assert.ok(!a.msgs.some((m) => m.type === 'state' && m.movie === 'Twin.mp4' && !m.playing));

  // Leaving on purpose: nothing pauses either.
  b.close();
  await sleep(1000);
  assert.ok(!a.msgs.some((m) => m.type === 'state' && m.movie === 'Twin.mp4' && !m.playing));

  // Gone for good: the room pauses, says why, and plays on when asked.
  b = await client('Dropper');
  b.drop();
  const s = await a.next(isState((m) => !m.playing), 3000);
  assert.equal(s.movie, 'Twin.mp4');
  const said = (m) => m.system && /Paused: Dropper lost their connection/.test(m.text);
  if (!a.msgs.some(said)) await a.next(said);     // it may have come with the pause
  a.send({ type: 'play' });
  await a.next(isState((m) => m.playing));
  a.send({ type: 'pause' });
  a.close();
});

test('a message that is far too long closes that connection and nothing else', async () => {
  const other = await client('Zara');
  // One let in, and one that is being turned away.
  for (const options of [{}, { origin: 'https://elsewhere.example' }]) {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`, options);
    ws.on('error', () => {});
    ws.on('open', () => ws.send('x'.repeat(20_000)));
    await new Promise((r) => { ws.on('close', r); });
  }
  other.send({ type: 'chat', text: 'still here' });
  assert.equal((await other.next((m) => m.type === 'chat')).text, 'still here');
  assert.equal(proc.exitCode, null);
  other.close();
});

test('refuses paths outside the movies folder', async () => {
  for (const p of ['/media/..%2f..%2fetc%2fpasswd', '/media/%2e%2e/%2e%2e/etc/passwd', '/..%2fserver.js']) {
    const res = await fetch(base + p);
    assert.equal(res.status, 404, p);
  }
});

test('serves the page and PWA files', async () => {
  for (const p of ['/', '/r/movie-night', '/libraries', '/saved', '/admin', '/settings', '/sw.js', '/filmstore.js', '/manifest.webmanifest', '/icons/icon-512.png']) {
    assert.equal((await fetch(base + p)).status, 200, p);
  }
});

test('play, pause, seek, hold and waiting stay in sync', async () => {
  const a = await client('Alex');
  const b = await client('Partner');

  a.send({ type: 'select', movie: 'Movie One.mp4' });
  let s = await b.next(isState((m) => m.movie === 'Movie One.mp4'));
  assert.equal(s.playing, false);
  assert.equal(s.pos, 0);

  // Both players report they have loaded.
  a.send({ type: 'loading', movie: 'Movie One.mp4', loading: false });
  b.send({ type: 'loading', movie: 'Movie One.mp4', loading: false });

  a.send({ type: 'play', pos: 0 });
  s = await b.next(isState((m) => m.running));
  assert.equal(s.playing, true);

  // The partner's player starts buffering: the room waits for them.
  b.send({ type: 'loading', movie: 'Movie One.mp4', loading: true });
  s = await a.next(isState((m) => !m.running));
  assert.equal(s.playing, true, 'still meant to play');
  assert.deepEqual(s.waiting, ['Partner']);

  // Making their own MP4 of the film: the others see how far along.
  b.send({ type: 'loading', movie: 'Movie One.mp4', loading: true, prep: 40.4 });
  s = await a.next(isState((m) => m.preparing?.length));
  assert.deepEqual(s.preparing, [{ name: 'Partner', pct: 40 }]);

  b.send({ type: 'loading', movie: 'Movie One.mp4', loading: false });
  await a.next(isState((m) => m.running));

  // Hold on pauses for both; resume carries on.
  b.send({ type: 'hold' });
  s = await a.next(isState((m) => m.hold));
  assert.equal(s.hold.name, 'Partner');
  assert.equal(s.running, false);
  const held = s.pos;
  await new Promise((r) => setTimeout(r, 300));
  a.send({ type: 'release' });
  s = await b.next(isState((m) => !m.hold && m.running));
  assert.ok(Math.abs(s.pos - held) < 0.1, 'clock did not move while held');

  a.send({ type: 'seek', pos: 42 });
  s = await b.next(isState((m) => m.pos >= 42));
  assert.ok(s.pos < 42.5);

  b.send({ type: 'pause', pos: 50 });
  s = await a.next(isState((m) => !m.playing));
  assert.equal(s.pos, 50);

  // "Play anyway" clears a stuck loader.
  b.send({ type: 'loading', movie: 'Movie One.mp4', loading: true });
  a.send({ type: 'play' });
  await a.next(isState((m) => m.playing && !m.running));
  a.send({ type: 'force' });
  await b.next(isState((m) => m.running));

  a.close();
  b.close();
});

test('chat and reactions reach everyone', async () => {
  const a = await client('A');
  const b = await client('B');
  a.send({ type: 'chat', text: '  hello there  ' });
  const msg = await b.next((m) => m.type === 'chat' && !m.system);
  assert.equal(msg.text, 'hello there');
  assert.equal(msg.from, 'A');

  b.send({ type: 'react', emoji: '😂' });
  const r = await a.next((m) => m.type === 'react');
  assert.equal(r.emoji, '😂');
  assert.equal(r.from, 'B');

  // Anyone's own pick goes, but only one emoji: never words.
  b.send({ type: 'react', emoji: 'buy now' });
  b.send({ type: 'react', emoji: '😂😂😂' });
  b.send({ type: 'react', emoji: '🐐' });
  const own = await a.next((m) => m.type === 'react');
  assert.equal(own.emoji, '🐐', 'the words and the run of three were dropped');

  // A late joiner gets the chat history.
  const c = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`);
  await new Promise((res) => c.once('open', res));
  c.send(JSON.stringify({ type: 'hello', name: 'C' }));
  const welcome = await new Promise((res) => c.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.type === 'welcome') res(m);
  }));
  assert.ok(welcome.chat.some((m) => m.text === 'hello there'));
  a.close(); b.close(); c.close();
});

test('picking a file that is not there is refused', async () => {
  const a = await client('A');
  a.send({ type: 'select', movie: '../../etc/passwd' });
  const err = await a.next((m) => m.type === 'error');
  assert.match(err.text, /isn’t there any more/);
  a.close();
});

test('speed is the same for everyone and moves the clock', async () => {
  const a = await client('A');
  const b = await client('B');
  a.send({ type: 'select', movie: 'Movie One.mp4' });
  await b.next(isState((m) => m.movie === 'Movie One.mp4'));
  a.send({ type: 'loading', movie: 'Movie One.mp4', loading: false });
  b.send({ type: 'loading', movie: 'Movie One.mp4', loading: false });
  a.send({ type: 'rate', rate: 2 });
  let s = await b.next(isState((m) => m.rate === 2));
  a.send({ type: 'rate', rate: 7 });           // not a speed on the list: ignored
  a.send({ type: 'play', pos: 10 });
  s = await b.next(isState((m) => m.running));
  assert.equal(s.rate, 2);
  await new Promise((r) => setTimeout(r, 500));
  a.send({ type: 'pause' });
  s = await b.next(isState((m) => !m.playing));
  assert.ok(s.pos > 10.8 && s.pos < 11.6, `2x for 0.5 s should add about 1 s, got ${s.pos}`);
  a.send({ type: 'rate', rate: 1 });
  await b.next(isState((m) => m.rate === 1));
  a.close(); b.close();
});

test('lists the subtitle and audio files next to a video', async () => {
  const a = await client('A');
  a.send({ type: 'select', movie: 'Twin.mp4' });
  const s = await a.next(isState((m) => m.movie === 'Twin.mp4'));
  assert.deepEqual(s.media.subtitleTracks.map((t) => t.label), ['English', 'Hindi']);
  assert.equal(s.media.subtitleTracks[1].src, '/media/Twin.Hindi.vtt');
  assert.deepEqual(s.media.audioTracks, [{ label: 'Tamil', src: '/media/Twin.Tamil.m4a' }]);
  a.close();
});

test('voice: who has their mic on, and setup messages passed between two people', async () => {
  const a = await client('A');
  const b = await client('B');
  a.send({ type: 'voice', on: true });
  const s = await b.next(isState((m) => m.users.some((u) => u.name === 'A' && u.voice)));
  const aId = s.users.find((u) => u.name === 'A').id;
  const bId = s.users.find((u) => u.name === 'B').id;
  a.send({ type: 'rtc', to: bId, data: { description: { type: 'offer', sdp: 'v=0' } } });
  const got = await b.next((m) => m.type === 'rtc');
  assert.equal(got.from, aId);
  assert.deepEqual(got.data, { description: { type: 'offer', sdp: 'v=0' } });
  // Nothing goes to someone who isn't there, or back to yourself.
  a.send({ type: 'rtc', to: 99999, data: { candidate: {} } });
  a.send({ type: 'rtc', to: aId, data: { candidate: {} } });
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!a.msgs.some((m) => m.type === 'rtc'));
  a.close();
  await b.next(isState((m) => !m.users.some((u) => u.name === 'A')));
  b.close();
});

test('video call: at most four people, and setup messages only between people in it', async () => {
  const [a, b, c, d, e] = await Promise.all(['CA', 'CB', 'CC', 'CD', 'CE'].map(client));
  const inCall = (m, name) => m.users.find((u) => u.name === name)?.call;
  a.send({ type: 'call', on: true, cam: true, mic: true });
  let s = await e.next(isState((m) => inCall(m, 'CA')));
  assert.equal(s.callMax, 4);
  assert.deepEqual(inCall(s, 'CA'), { cam: true, mic: true });
  const id = (name) => s.users.find((u) => u.name === name).id;

  // Someone not in the call can't send setup messages to it, nor get them.
  e.send({ type: 'call-rtc', to: id('CA'), data: { candidate: {} } });
  a.send({ type: 'call-rtc', to: id('CE'), data: { candidate: {} } });

  for (const x of [b, c, d]) x.send({ type: 'call', on: true, cam: false, mic: true });
  s = await e.next(isState((m) => ['CB', 'CC', 'CD'].every((n) => inCall(m, n))));
  assert.deepEqual(inCall(s, 'CB'), { cam: false, mic: true });

  // The fifth is turned away and stays out.
  e.send({ type: 'call', on: true });
  const full = await e.next((m) => m.type === 'call-full');
  assert.equal(full.max, 4);
  a.send({ type: 'call-rtc', to: id('CB'), data: { description: { type: 'offer', sdp: 'v=0' } } });
  const got = await b.next((m) => m.type === 'call-rtc');
  assert.equal(got.from, id('CA'));
  assert.ok(!e.msgs.some((m) => m.type === 'call-rtc'));
  assert.ok(!a.msgs.some((m) => m.type === 'call-rtc'));
  assert.ok(!e.msgs.some((m) => m.type === 'state' && inCall(m, 'CE')));

  // Turning the camera off is just an update; leaving makes room.
  b.send({ type: 'call', on: true, cam: false, mic: false });
  await e.next(isState((m) => inCall(m, 'CB')?.mic === false));
  d.close();
  await e.next(isState((m) => !m.users.some((u) => u.name === 'CD')));
  e.send({ type: 'call', on: true, cam: true, mic: true });
  await a.next(isState((m) => inCall(m, 'CE')));
  e.send({ type: 'call', on: false });
  await a.next(isState((m) => !inCall(m, 'CE') && m.users.some((u) => u.name === 'CE')));
  for (const x of [a, b, c, e]) x.close();
});

test('thumbnails: only for videos in the library, and a broken file is a 404, not a crash', async () => {
  for (const key of ['notes.txt', '../etc/passwd', 'nothing.mp4', 'Movie One.mp4']) {
    const res = await fetch(`${base}/thumb/${encodeURIComponent(key)}`);
    assert.equal(res.status, 404, key);
  }
  assert.equal((await fetch(`${base}/api/movies`)).status, 200);   // still up
});

test('/api/me says this Sang has no accounts', async () => {
  assert.deepEqual(await (await fetch(`${base}/api/me`)).json(), { hosted: false, maxPeople: 8, audioUpload: true });
});
