// Rooms: each has its own state and chat; a password keeps it to people who
// know it, and a signed cookie keeps them signed in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-rooms-'));
const stateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-rooms-state-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
let proc;

fs.writeFileSync(path.join(dir, 'A.mp4'), 'x');
fs.writeFileSync(path.join(dir, 'B.mp4'), 'x');

before(async () => {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sang-')), MOVIES_DIR: dir, XDG_STATE_HOME: stateHome, SANG_SETTINGS_FILE: path.join(stateHome, 'settings.json') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
});
after(() => {
  proc.kill();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(stateHome, { recursive: true, force: true });
});

const post = (p, body, cookie) => fetch(base + p, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body),
});
const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

// Connect to a room: resolves with the first state, or rejects with the close code.
function join(room, name, cookie) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}`, { headers: cookie ? { Cookie: cookie } : {} });
    const msgs = [];
    const waiters = [];
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      msgs.push(m);
      for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
      if (m.type === 'welcome') resolve(c);
    });
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', name })));
    ws.on('close', (code) => { c.closed = code; reject(Object.assign(new Error(`closed ${code}`), { code })); for (const w of waiters) w.resolve({ type: 'closed', code }); });
    const c = {
      ws, msgs,
      send: (m) => ws.send(JSON.stringify(m)),
      next: (pred, ms = 2000) => new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('timed out')), ms);
        waiters.push({ pred, resolve: (m) => { clearTimeout(t); res(m); } });
      }),
      // Like next, but a message that already came counts too.
      seen: (pred, ms) => msgs.find(pred) || c.next(pred, ms),
      close: () => ws.close(),
    };
  });
}

test('starts with one open room, and lists it', async () => {
  const { rooms } = await (await fetch(base + '/api/rooms')).json();
  assert.deepEqual(rooms.map((r) => [r.id, r.name, r.locked]), [['movie-night', 'Movie night', false]]);
  assert.equal((await fetch(base + '/r/movie-night')).status, 200);
  assert.equal((await fetch(base + '/api/rooms/nope')).status, 404);
});

test('rooms are separate: their own movie and chat', async () => {
  const res = await post('/api/rooms', { name: 'Upstairs!' });
  assert.equal(res.status, 201);
  const made = await res.json();
  assert.equal(made.id, 'upstairs');
  assert.equal(made.locked, false);

  const a = await join('movie-night', 'A');
  const b = await join('upstairs', 'B');
  a.send({ type: 'select', movie: 'A.mp4' });
  await a.next((m) => m.type === 'state' && m.movie === 'A.mp4');
  b.send({ type: 'chat', text: 'only upstairs' });
  await b.next((m) => m.type === 'chat' && m.text === 'only upstairs');
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!b.msgs.some((m) => m.type === 'state' && m.movie === 'A.mp4'));
  assert.ok(!a.msgs.some((m) => m.type === 'chat' && m.text === 'only upstairs'));

  const { rooms } = await (await fetch(base + '/api/rooms')).json();
  const mn = rooms.find((r) => r.id === 'movie-night');
  assert.equal(mn.watching, 'A');
  assert.deepEqual(mn.names, ['A']);
  a.close(); b.close();

  // A second room with the same name gets its own link.
  assert.equal((await (await post('/api/rooms', { name: 'Upstairs' })).json()).id, 'upstairs-2');
  await assert.rejects(join('nowhere', 'X'), (e) => e.code === 4404);
});

test('a password keeps a room to people who know it, and a cookie keeps them in', async () => {
  const res = await post('/api/rooms', { name: 'Secret', password: 'open sesame' });
  assert.equal(res.status, 201);
  const owner = cookieOf(res);
  assert.match(res.headers.get('set-cookie'), /^wp_secret=.*HttpOnly.*SameSite=Strict/);

  // Not signed in: no way into the socket, and the list hides who and what.
  await assert.rejects(join('secret', 'Nosy'), (e) => e.code === 4401);
  await assert.rejects(join('secret', 'Nosy', 'wp_secret=1.9999999999.forged'), (e) => e.code === 4401);
  const info = await (await fetch(base + '/api/rooms/secret')).json();
  assert.deepEqual(info, { id: 'secret', name: 'Secret', locked: true, access: false });

  const o = await join('secret', 'Owner', owner);
  o.send({ type: 'select', movie: 'B.mp4' });
  await o.next((m) => m.type === 'state' && m.movie === 'B.mp4');
  const listed = (await (await fetch(base + '/api/rooms')).json()).rooms.find((r) => r.id === 'secret');
  assert.equal(listed.watching, null);
  assert.deepEqual(listed.names, []);
  assert.equal(listed.people, 1);

  assert.equal((await post('/api/rooms/secret/join', { password: 'nope' })).status, 403);
  const ok = await post('/api/rooms/secret/join', { password: 'open sesame' });
  assert.equal(ok.status, 200);
  const guest = cookieOf(ok);
  const g = await join('secret', 'Guest', guest);
  assert.equal((await (await fetch(base + '/api/rooms/secret', { headers: { Cookie: guest } })).json()).access, true);

  // The password is only stored hashed.
  const saved = fs.readFileSync(path.join(stateHome, 'watch-party', 'rooms.json'), 'utf8');
  assert.ok(!saved.includes('open sesame'));

  // Changing it signs everyone out; the one who changed it gets a new cookie.
  const changed = await post('/api/rooms/secret/password', { password: 'new one' }, owner);
  assert.equal(changed.status, 200);
  const owner2 = cookieOf(changed);
  assert.equal((await g.next((m) => m.type === 'closed')).code, 4401);
  await assert.rejects(join('secret', 'Guest', guest), (e) => e.code === 4401);
  const o2 = await join('secret', 'Owner', owner2);

  // Changing needs access; signing out clears the cookie.
  assert.equal((await post('/api/rooms/secret/password', { password: '' })).status, 403);
  assert.match((await post('/api/rooms/secret/leave', {})).headers.get('set-cookie'), /Max-Age=0/);

  // Deleting sends everyone in it away.
  assert.equal((await post('/api/rooms/secret/delete', {}, owner2)).status, 200);
  assert.equal((await o2.next((m) => m.type === 'closed')).code, 4404);
  assert.equal((await fetch(base + '/api/rooms/secret')).status, 404);
  o.close();
});

test('only JSON is accepted, so other sites can’t post forms here', async () => {
  const res = await fetch(base + '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'name=x' });
  assert.equal(res.status, 400);
});

test('wrong guesses are slowed down', async () => {
  await post('/api/rooms', { name: 'Vault', password: 'right' });
  for (let i = 0; i < 3; i++) assert.equal((await post('/api/rooms/vault/join', { password: 'wrong' })).status, 403);
  const res = await post('/api/rooms/vault/join', { password: 'right' });
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get('retry-after')) >= 1);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await post('/api/rooms/vault/join', { password: 'right' })).status, 200);
});

test('control from outside a browser: play, skip, speed; locked rooms need the cookie', async () => {
  const res = await post('/api/rooms', { name: 'Remote', password: 'pw' });
  const cookie = cookieOf(res);
  const { id } = await res.json();
  const a = await join(id, 'Ann', cookie);
  assert.equal((await post(`/api/rooms/${id}/control`, { action: 'play' })).status, 403);
  assert.equal((await post(`/api/rooms/${id}/control`, { action: 'play' }, cookie)).status, 409);   // nothing picked yet
  a.send({ type: 'select', movie: 'A.mp4' });
  await a.next((m) => m.type === 'state' && m.movie === 'A.mp4');
  let r = await (await post(`/api/rooms/${id}/control`, { action: 'forward', seconds: 30 }, cookie)).json();
  assert.equal(r.position, 30);
  r = await (await post(`/api/rooms/${id}/control`, { action: 'toggle' }, cookie)).json();
  assert.equal(r.playing, true);
  const st = await a.seen((m) => m.type === 'state' && m.playing);
  assert.ok(st.pos >= 30);
  r = await (await post(`/api/rooms/${id}/control`, { action: 'faster', by: 'Bar' }, cookie)).json();
  assert.equal(r.rate, 1.25);
  await a.seen((m) => m.type === 'chat' && /Bar set the speed to 1.25×/.test(m.text));
  assert.equal((await post(`/api/rooms/${id}/control`, { action: 'explode' }, cookie)).status, 400);
  const listed = (await (await fetch(base + '/api/rooms', { headers: { Cookie: cookie } })).json()).rooms.find((x) => x.id === id);
  assert.equal(listed.rate, 1.25);
  assert.ok(listed.position >= 30);
  a.close();
});

test('play from a phone: the file lands in "From phones" and starts for the room', async () => {
  const a = await join('movie-night', 'Ann');
  const put = (name, body, headers = {}) => fetch(`${base}/api/rooms/movie-night/upload?name=${encodeURIComponent(name)}&by=TJ`,
    { method: 'PUT', headers: { 'Content-Type': 'video/mp4', ...headers }, body });
  const r = await put('../../Holiday clip.mp4', Buffer.alloc(5000, 1));
  assert.equal(r.status, 201);
  const body = await r.json();
  assert.equal(body.movie, 'From phones/Holiday clip.mp4');
  assert.equal(fs.statSync(path.join(dir, 'From phones', 'Holiday clip.mp4')).size, 5000);
  await a.seen((m) => m.type === 'state' && m.movie === 'From phones/Holiday clip.mp4');
  await a.seen((m) => m.type === 'chat' && /TJ played Holiday clip from their phone/.test(m.text));
  // Same name again: kept apart, nothing overwritten.
  assert.equal((await (await put('Holiday clip.mp4', Buffer.alloc(10))).json()).movie, 'From phones/Holiday clip (2).mp4');
  assert.equal(fs.statSync(path.join(dir, 'From phones', 'Holiday clip.mp4')).size, 5000);
  // Not a video, wrong method, and no leftovers.
  assert.equal((await put('notes.txt', 'hi')).status, 400);
  assert.equal((await fetch(`${base}/api/rooms/movie-night/upload?name=a.mp4`, { method: 'POST', body: 'x' })).status, 405);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'From phones')).sort(), ['Holiday clip (2).mp4', 'Holiday clip.mp4']);
  a.close();
});

test('uploading to a locked room needs its cookie', async () => {
  const res = await post('/api/rooms', { name: 'Private', password: 'pw' });
  const { id } = await res.json();
  const r = await fetch(`${base}/api/rooms/${id}/upload?name=x.mp4`, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: 'x' });
  assert.equal(r.status, 403);
});

test('hold for 2×: everyone speeds up, and it goes back when they let go or leave', async () => {
  const res = await post('/api/rooms', { name: 'Boost' });
  const { id } = await res.json();
  const a = await join(id, 'Ann');
  const b = await join(id, 'Ben');
  a.send({ type: 'select', movie: 'A.mp4' });
  a.send({ type: 'rate', rate: 1.25 });
  await b.next((m) => m.type === 'state' && m.rate === 1.25);
  a.send({ type: 'boost', on: true });
  let st = await b.next((m) => m.type === 'state' && m.boost);
  assert.equal(st.rate, 2);
  assert.equal(st.boost.name, 'Ann');
  await b.seen((m) => m.type === 'chat' && /Ann is holding for 2×/.test(m.text));
  b.send({ type: 'boost', on: false });                  // not Ben's hold to end
  a.send({ type: 'boost', on: false });
  st = await b.next((m) => m.type === 'state' && !m.boost);
  assert.equal(st.rate, 1.25);
  a.send({ type: 'boost', on: true });
  await b.next((m) => m.type === 'state' && m.boost);
  a.close();                                             // leaving ends it too
  st = await b.next((m) => m.type === 'state' && !m.boost);
  assert.equal(st.rate, 1.25);
  b.close();
});
