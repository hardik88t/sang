// Sang's one password (every device but this PC), the switches around it,
// and the admin API the Omarchy plugin uses.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { adminToken } from '../auth.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const movies = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-gate-movies-'));
const stateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-gate-state-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
let proc;
let admin;

fs.writeFileSync(path.join(movies, 'Film.mp4'), 'x'.repeat(100));

// How Tailscale marks a request: Funnel visitors come with X-Forwarded-For
// only; people on the tailnet also carry their login.
const internet = { 'X-Forwarded-For': '203.0.113.7' };
const tailnet = { 'X-Forwarded-For': '100.64.0.2', 'Tailscale-User-Login': 'friend@example.com' };

const sangDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sang-'));
async function startServer() {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: sangDir, MOVIES_DIR: movies, XDG_STATE_HOME: stateHome, SANG_SETTINGS_FILE: path.join(stateHome, 'settings.json') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
}

before(async () => {
  await startServer();
  admin = { 'X-Sang-Admin': adminToken(fs.readFileSync(path.join(stateHome, 'watch-party', 'secret'))) };
});

after(() => {
  proc.kill();
  fs.rmSync(movies, { recursive: true, force: true });
  fs.rmSync(stateHome, { recursive: true, force: true });
});

const get = (p, headers = {}) => fetch(base + p, { headers });
const post = (p, body, headers = {}) => fetch(base + p, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const setPassword = (password) => post('/api/site', { password }, admin);
// The server accepts the socket, then closes it at once (4403) if the
// visitor lacks the password; one still open after a moment got in.
const wsCloses = (headers) => new Promise((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`, { headers });
  ws.on('open', () => setTimeout(() => { resolve('open'); ws.close(); }, 300));
  ws.on('close', (code) => resolve(code));
  ws.on('error', () => {});
});

test('the admin endpoints refuse anyone without the admin token', async () => {
  assert.equal((await post('/api/site', { password: 'letmein' })).status, 403);
  assert.equal((await get('/api/site')).status, 403);
  assert.equal((await get('/api/convert')).status, 403);
  assert.equal((await get('/api/convert', admin)).status, 200);
  assert.deepEqual(await (await get('/api/site', admin)).json(), { password: false });
});

test('a password is 4 to 200 characters', async () => {
  assert.equal((await setPassword('abc')).status, 400);
  assert.equal((await setPassword(42)).status, 400);
});

const setSettings = (patch) => post('/api/admin/settings', patch, admin);

test('with no password, Sang is open on the tailnet but closed to the internet', async () => {
  const page = await get('/', { ...internet, Accept: 'text/html' });
  assert.equal(page.status, 403);
  assert.match(await page.text(), /no password yet/);
  assert.equal((await get('/api/movies', internet)).status, 403);
  assert.equal(await wsCloses(internet), 4403);
  assert.equal((await get('/api/movies', tailnet)).status, 200);
  assert.equal((await get('/api/movies')).status, 200);
});

test('with a password, every device but this PC is asked, and stays signed in', async () => {
  assert.equal((await setPassword('popcorn')).status, 200);
  try {
    const page = await get('/r/movie-night', { ...internet, Accept: 'text/html' });
    assert.equal(page.status, 401);
    assert.match(await page.text(), /password/);
    assert.equal((await get('/api/movies', internet)).status, 401);
    assert.equal((await get('/media/Film.mp4', internet)).status, 401);
    assert.equal((await get('/icons/icon.svg', internet)).status, 200);
    assert.equal(await wsCloses(internet), 4403);

    // The tailnet is asked too (unless trustTailnet is on); this PC never is.
    assert.equal((await get('/api/movies', tailnet)).status, 401);
    assert.equal((await get('/api/rooms', tailnet)).status, 401, 'the rooms list too');
    assert.equal((await get('/api/movies')).status, 200);
    assert.equal((await setSettings({ trustTailnet: true })).status, 200);
    assert.equal((await get('/api/movies', tailnet)).status, 200, 'trusted tailnet devices skip it');
    assert.equal((await get('/api/movies', internet)).status, 401, 'but not the internet');
    await setSettings({ trustTailnet: false });
    // A forged login header is dropped by Tailscale, so one alone (no
    // X-Forwarded-For) is just this PC; that is not a way around it either.

    assert.equal((await post('/api/site/login', { password: 'nope' }, internet)).status, 403);
    const ok = await post('/api/site/login', { password: 'popcorn' }, internet);
    assert.equal(ok.status, 200);
    const cookie = ok.headers.get('set-cookie').split(';')[0];
    assert.match(cookie, /^sang_site=/);
    const signedIn = { ...internet, Cookie: cookie };
    assert.equal((await get('/api/movies', signedIn)).status, 200);
    assert.equal(await wsCloses(signedIn), 'open');

    // Guests off: the internet is kept out even with the password.
    await setSettings({ guests: false });
    assert.equal((await get('/api/movies', signedIn)).status, 403);
    assert.equal(await wsCloses(signedIn), 4403);
    await setSettings({ guests: true });

    // A new password signs every device out.
    await setPassword('popcorn2');
    assert.equal((await get('/api/movies', signedIn)).status, 401);
  } finally {
    await setPassword(null);
  }
  assert.equal((await get('/api/movies', internet)).status, 403);
});

test('settings: only the admin token changes them, and bad values change nothing', async () => {
  assert.equal((await post('/api/admin/settings', { chat: false })).status, 403);
  assert.equal((await get('/api/admin/status')).status, 403);
  assert.equal((await setSettings({ maxPeople: 1 })).status, 400);
  assert.equal((await setSettings({ chat: 'no' })).status, 400);
  assert.equal((await setSettings({ chat: false, nope: true })).status, 400);
  const st = await (await get('/api/admin/status', admin)).json();
  assert.equal(st.settings.chat, true, 'unchanged by the refused patch');
  assert.equal(st.settings.maxPeople, 8);
  const saved = JSON.parse(fs.readFileSync(path.join(stateHome, 'settings.json'), 'utf8'));
  assert.equal(saved.chat, true);
});

test('the password is remembered across restarts, and so are signed-in devices', async () => {
  assert.equal((await setPassword('popcorn')).status, 200);
  try {
    const ok = await post('/api/site/login', { password: 'popcorn' }, internet);
    const signedIn = { ...internet, Cookie: ok.headers.get('set-cookie').split(';')[0] };

    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
    await startServer();

    assert.deepEqual(await (await get('/api/site', admin)).json(), { password: true }, 'still set');
    assert.equal((await get('/api/movies', internet)).status, 401, 'still asked of strangers');
    assert.equal((await get('/api/movies', tailnet)).status, 401, 'and of the tailnet');
    assert.equal((await get('/api/movies', signedIn)).status, 200, 'a signed-in phone stays in');
    assert.equal((await post('/api/site/login', { password: 'popcorn' }, internet)).status, 200, 'the same password works');
  } finally {
    await setPassword(null);
  }
});

// A person in a room, as a page is: says hello, keeps every message.
async function person(name, headers = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=movie-night`, { headers });
  const msgs = [];
  const waiters = [];
  let closed = null;
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  const closedP = new Promise((r) => ws.on('close', (code) => { closed = code; r(code); }));
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'hello', name }));
  const p = {
    msgs, closedP, get closed() { return closed; },
    send: (m) => ws.send(JSON.stringify(m)),
    next: (pred, ms = 3000) => {
      const had = msgs.find(pred);
      if (had) return Promise.resolve(had);
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timed out')), ms);
        waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
      });
    },
    close: () => ws.close(1001),
  };
  await p.next((m) => m.type === 'welcome' || m.type === 'error');
  return p;
}

test('switches are enforced by the server: calls, voice, chat, room size', async () => {
  const a = await person('Ana');
  const b = await person('Ben');
  a.send({ type: 'call', on: true, cam: true, mic: true });
  await b.next((m) => m.type === 'state' && m.users.some((u) => u.name === 'Ana' && u.call));

  // Calls off: the call ends, and starting one is refused.
  const ended = b.next((m) => m.type === 'state' && m.features?.calls === false);
  await setSettings({ videoCalls: false, chat: false, voiceChat: false });
  const s = await ended;
  assert.ok(!s.users.some((u) => u.call), 'the call ended');
  b.send({ type: 'call', on: true });
  assert.match((await b.next((m) => m.type === 'error')).text, /calls are off/);
  b.send({ type: 'chat', text: 'hi' });
  await b.next((m) => m.type === 'error' && /Chat is off/.test(m.text));
  b.send({ type: 'voice', on: true });
  await b.next((m) => m.type === 'error' && /Voice chat is off/.test(m.text));
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(!a.msgs.some((m) => m.type === 'chat' && m.text === 'hi'), 'nobody got the chat');

  // Room size: the third person is turned away at two.
  await setSettings({ maxPeople: 2, videoCalls: true, chat: true, voiceChat: true });
  const c = await person('Cy');
  assert.match(c.msgs.find((m) => m.type === 'error').text, /full/);
  assert.equal(await c.closedP, 4029);
  await setSettings({ maxPeople: 8 });
  a.close(); b.close();
});

test('kick: the person is removed and kept out of that room for a while', async () => {
  const a = await person('Ana');
  const intruder = await person('Mallory', { 'X-Forwarded-For': '100.64.0.9', 'Tailscale-User-Login': 'm@example.com' });
  const st = await (await get('/api/admin/status', admin)).json();
  const who = st.rooms.find((r) => r.id === 'movie-night').people.find((p) => p.name === 'Mallory');
  assert.equal(who.from, 'tailnet');
  const kick = await post('/api/admin/kick', { room: 'movie-night', id: who.id, minutes: 5 }, admin);
  assert.equal(kick.status, 200);
  assert.equal(await intruder.closedP, 4003);
  assert.ok(intruder.msgs.some((m) => m.type === 'kicked'));
  await a.next((m) => m.type === 'chat' && /Mallory was removed/.test(m.text));
  // Back again from the same device: refused.
  assert.equal(await wsCloses({ 'X-Forwarded-For': '100.64.0.9', 'Tailscale-User-Login': 'm@example.com' }), 4003);
  assert.equal((await post('/api/admin/kick', { room: 'movie-night', id: 99999 }, admin)).status, 404);
  a.close();
});
