// A video whose link keeps failing gets a note in the Library: what counts as
// failing, how often it takes, and what takes the note away.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker, { Room } from '../worker/src/index.js';
import { startSession } from '../worker/src/auth.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sqlite = await import('node:sqlite').catch(() => null);
const skip = { skip: !sqlite && 'needs node:sqlite (Node 22+)' };
const LINK = 'https://cdn.example/Clip.mp4';
const real = globalThis.fetch;
after(() => { globalThis.fetch = real; });

let db, env, asha, ben, answer;
beforeEach(async () => {
  if (skip.skip) return;
  db = new sqlite.DatabaseSync(':memory:');
  const dir = path.join(root, 'worker', 'migrations');
  for (const f of fs.readdirSync(dir).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  db.exec("INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES (1, 'asha', 'h', 's', 1, 'user', 0), (2, 'ben', 'h', 's', 1, 'user', 0)");
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a), first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }), run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  env = { DB: { prepare: (sql) => stmt(sql) }, SANG_PUBLIC_URL: 'https://sang.example', SANG_DRIVE_KEY: 'k', ROOMS: { idFromName: (n) => n, get: () => { throw new Error('no room may be asked'); } } };
  [asha, ben] = await Promise.all([1, 2].map(async (id) => `sang_session=${await startSession(env, id)}`));
  answer = () => new Response('x', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
  globalThis.fetch = async (u) => answer(new URL(u.url || u));
});

const call = async (cookie, method, url, body) => {
  const res = await worker.fetch(new Request(`https://sang.example${url}`, { method, headers: { cookie, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { waitUntil() {} });
  return { status: res.status, ...await res.json() };
};
const play = (cookie, body = { link: LINK }) => call(cookie, 'POST', '/api/play', body);
const failing = async (cookie) => (await call(cookie, 'GET', '/api/libraries')).media.map((m) => Boolean(m.failing));
const later = () => db.exec('UPDATE media SET failed_at = failed_at - 60000');
const refuse = (status) => { answer = () => new Response('no', { status }); };

test('the second failure in a row puts a note on it, for everyone who has it, and playing takes it off', skip, async () => {
  await play(asha); await play(ben);
  refuse(403);
  assert.equal((await play(asha)).status, 400);
  assert.deepEqual(await failing(asha), [false]);
  await play(asha);                                  // straight away again: still the same try
  assert.deepEqual(await failing(asha), [false]);
  later();
  await play(asha);
  assert.deepEqual([await failing(asha), await failing(ben)], [[true], [true]]);
  assert.equal((await call(asha, 'GET', '/api/libraries')).media.length, 1, 'never taken out by itself');
  answer = () => new Response('x', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
  assert.equal((await play(ben)).status, 200);
  assert.deepEqual(await failing(asha), [false]);
});

test('a player giving up counts only when the link really doesn’t open', skip, async () => {
  await play(asha);
  for (let i = 0; i < 3; i++) { assert.deepEqual(await play(asha, { link: LINK, check: true }), { status: 200, ok: true }); later(); }
  assert.deepEqual(await failing(asha), [false], 'a film this browser can’t play');
  refuse(410);
  for (let i = 0; i < 2; i++) { await play(asha, { movie: `url:${LINK}`, check: true }); later(); }
  assert.deepEqual(await failing(asha), [true]);
  // Looking plays nothing and keeps nothing.
  answer = () => new Response('x', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
  await play(ben, { link: LINK, check: true });
  assert.deepEqual(await failing(ben), []);
});

test('being asked too often isn’t an expired link', skip, async () => {
  await play(asha);
  refuse(429);
  for (let i = 0; i < 3; i++) { await play(asha); later(); }
  assert.deepEqual(await failing(asha), [false]);
  const drive = { link: `https://drive.google.com/file/d/${'D'.repeat(28)}/view` };
  answer = () => Response.json({ name: 'Moon.mp4', mimeType: 'video/mp4', size: '10', md5Checksum: 'a' });
  await play(asha, drive);
  answer = () => Response.json({ error: { errors: [{ reason: 'downloadQuotaExceeded' }] } }, { status: 403 });
  for (let i = 0; i < 3; i++) { await play(asha, drive); later(); }
  assert.deepEqual(await failing(asha), [false, false]);
  answer = () => Response.json({ error: {} }, { status: 404 });
  for (let i = 0; i < 2; i++) { await play(asha, drive); later(); }
  assert.deepEqual((await failing(asha)).sort(), [false, true]);
});

test('a link that fails in a room counts too', skip, async () => {
  await play(asha);
  refuse(404);
  const room = new Room({ storage: { get: async () => undefined, put: async () => {}, delete: async () => {} }, waitUntil() {} }, env);
  await room.load('r1', 'R1');
  const ws = { send() {}, close() {} };
  room.room.clients.set(ws, { id: 1, name: 'asha', account: 'asha', voice: false, call: null });
  for (let i = 0; i < 2; i++) { await room.webSocketMessage(ws, JSON.stringify({ type: 'link', url: LINK })); later(); }
  assert.deepEqual(await failing(asha), [true]);
});
