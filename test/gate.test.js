// Sang's password for visitors from the internet (Tailscale Funnel), and the
// admin-only endpoints the bar widget uses.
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
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: sangDir, MOVIES_DIR: movies, XDG_STATE_HOME: stateHome },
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

test('with no password, internet visitors get Sang', async () => {
  assert.equal((await get('/', internet)).status, 200);
  assert.equal((await get('/api/movies', internet)).status, 200);
});

test('with a password, only internet visitors are asked, and they stay signed in', async () => {
  assert.equal((await setPassword('popcorn')).status, 200);
  try {
    const page = await get('/r/movie-night', { ...internet, Accept: 'text/html' });
    assert.equal(page.status, 401);
    assert.match(await page.text(), /password/);
    assert.equal((await get('/api/movies', internet)).status, 401);
    assert.equal((await get('/media/Film.mp4', internet)).status, 401);
    assert.equal((await get('/icons/icon.svg', internet)).status, 200);
    assert.equal(await wsCloses(internet), 4403);

    // The tailnet and this PC are never asked.
    assert.equal((await get('/api/movies', tailnet)).status, 200);
    assert.equal((await get('/api/movies')).status, 200);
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

    // A new password signs every device out.
    await setPassword('popcorn2');
    assert.equal((await get('/api/movies', signedIn)).status, 401);
  } finally {
    await setPassword(null);
  }
  assert.equal((await get('/api/movies', internet)).status, 200);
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
    assert.equal((await get('/api/movies', signedIn)).status, 200, 'a signed-in phone stays in');
    assert.equal((await post('/api/site/login', { password: 'popcorn' }, internet)).status, 200, 'the same password works');
  } finally {
    await setPassword(null);
  }
});
