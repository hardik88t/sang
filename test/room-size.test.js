// A room's own size: a room for two never holds a third person, its
// maker changes the name and the limit, and nobody already inside is sent out.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createRoomEngine, makeRoom, people, headcount, cleanMax, newMax, TIMING } from '../room.js';
import { Room } from '../worker/src/room.js';
const sqlite = await import('node:sqlite').catch(() => null);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// ---------------------------------------------------------------- the engine
let nextId = 1;
function engineRoom(props = {}, site = {}) {
  const engine = createRoomEngine({
    send: (c, m) => c.got.push(m), close: (c, code) => { c.closed = code; },
    settings: () => ({ maxPeople: 8, ...site }), media: () => null, title: () => '', canSelect: () => true,
  });
  const room = makeRoom({ id: 'r', name: 'R', ...props });
  const enter = (who, { clientId = `${who}-${nextId}`, address = who, account } = {}) => {
    const c = { got: [], me: { id: nextId++, address, account } };
    engine.connect(room, c, c.me);
    engine.handle(room, c, c.me, { type: 'hello', name: who, clientId });
    if (c.closed) engine.disconnect(room, c, c.closed);
    return c;
  };
  return { engine, room, enter };
}
const names = (room) => people(room).map((c) => c.name);

test('a limit is a whole number from 2 to the site’s most, or none', () => {
  assert.deepEqual([null, 1, 2, 5, 99].map((v) => cleanMax(v, 8)), [null, 2, 2, 5, 8]);
  assert.deepEqual(['2', 2.5, NaN, {}, true].map((v) => cleanMax(v, 8)), Array(5).fill(undefined));
});

test('a room for two never holds a third person', () => {
  const { room, enter } = engineRoom({ maxPeople: 2 });
  enter('asha');
  enter('ben');
  const c = enter('cara');
  assert.equal(c.closed, 4029);
  assert.match(c.got.find((m) => m.type === 'error').text, /for two people/);
  assert.deepEqual(names(room), ['asha', 'ben']);
});

test('the same person’s second tab or phone isn’t a third person', () => {
  const { room, enter } = engineRoom({ maxPeople: 2 });
  enter('asha', { account: 'asha', address: '1' });
  enter('ben', { account: 'ben', address: '2' });
  assert.equal(enter('asha', { account: 'asha', address: '3' }).closed, undefined);
  assert.equal(headcount(room), 2);
  assert.equal(enter('cara', { account: 'cara', address: '2' }).closed, 4029);

  // With no accounts, a name alone doesn't make someone the same person.
  const pc = engineRoom({ maxPeople: 2 });
  pc.enter('asha', { address: '1' });
  pc.enter('ben', { address: '2' });
  assert.equal(pc.enter('ben', { address: '2' }).closed, undefined);
  assert.equal(pc.enter('ben', { address: '9' }).closed, 4029);
});

test('a dropped phone keeps its place for a while, and gets back in', () => {
  const { engine, room, enter } = engineRoom({ maxPeople: 2 });
  enter('asha');
  const ben = enter('ben', { clientId: 'ben-tab' });
  // Its old connection still counts as here: the new one takes its place.
  const again = enter('ben', { clientId: 'ben-tab', address: 'other network' });
  assert.equal(again.closed, undefined);
  assert.equal(ben.closed, 4001);

  engine.disconnect(room, again, 1006);
  assert.equal(enter('cara').closed, 4029, 'its place is kept');
  const back = enter('ben', { address: 'other network' });
  assert.equal(back.closed, undefined);

  engine.disconnect(room, back, 1006);
  room.dropped.set('ben', Date.now() - TIMING.dropPauseMs - 1);
  assert.equal(enter('cara').closed, undefined, 'gone too long: the place is free');
});

test('leaving on purpose frees the place at once', () => {
  const { engine, room, enter } = engineRoom({ maxPeople: 2 });
  enter('asha');
  engine.disconnect(room, enter('ben'), 4000);
  assert.equal(enter('cara').closed, undefined);
});

test('the site’s limit still counts, whatever the room says', () => {
  const { enter } = engineRoom({ maxPeople: 6 }, { maxPeople: 2 });
  enter('asha');
  enter('ben');
  assert.equal(enter('cara').closed, 4029);
});

test('a lower limit sends nobody out, and everyone sees the new name and limit at once', () => {
  const { engine, room, enter } = engineRoom();
  const [a, b, c] = ['asha', 'ben', 'cara'].map((n) => enter(n));
  engine.edit(room, { name: 'Us', maxPeople: 2 });
  assert.deepEqual([a, b, c].map((x) => x.closed), [undefined, undefined, undefined]);
  for (const x of [a, b, c]) assert.deepEqual(x.got.filter((m) => m.type === 'state').at(-1).room, { id: 'r', name: 'Us', locked: false, maxPeople: 2 });
  assert.equal(enter('dev').closed, 4029);
  engine.disconnect(room, a, 4000);
  assert.equal(enter('dev').closed, 4029, 'still two here');
  engine.edit(room, { maxPeople: null });
  assert.equal(enter('dev').closed, undefined);
});

test('a new room holds four, unless it says or the site allows no more', () => {
  assert.deepEqual([8, 5, 4, 2].map((site) => newMax(undefined, site)), [4, 4, null, null]);
  assert.deepEqual([null, 2, 6, 99].map((v) => newMax(v, 8)), [null, 2, 6, 8]);
});

// ------------------------------------------------------------- the PC's Sang
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-size-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
let proc;
const start = async () => {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: path.join(state, 'sang'), MOVIES_DIR: state, XDG_STATE_HOME: state, SANG_SETTINGS_FILE: path.join(state, 'settings.json') },
  });
  await new Promise((r) => proc.stdout.once('data', r));
};
const stop = () => new Promise((r) => { proc.once('exit', r); proc.kill(); });
before(start);
after(async () => { await stop(); fs.rmSync(state, { recursive: true, force: true }); });
const pc = async (p, body, cookie) => {
  const res = await fetch(`http://127.0.0.1:${PORT}${p}`, body === undefined ? { headers: { Cookie: cookie || '' } } : { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie || '' }, body: JSON.stringify(body) });
  return { status: res.status, cookie: (res.headers.get('set-cookie') || '').split(';')[0], body: await res.json() };
};
// In the room (resolves with the socket), or the code it was turned away with.
const enterPc = (room, name) => new Promise((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}`);
  ws.states = [];
  ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', name })));
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'state') ws.states.push(m); if (m.type === 'welcome') resolve(ws); });
  ws.on('close', (code) => resolve(code));
});

test('on the PC: a room for two, renamed and resized, kept over a restart', async () => {
  const made = (await pc('/api/rooms', { name: 'Us two', maxPeople: 2 })).body;
  assert.equal((await pc('/api/me')).body.maxPeople, 8);
  assert.equal((await pc('/api/rooms', { name: 'x', maxPeople: 'lots' })).status, 400);
  const four = (await pc('/api/rooms', { name: 'Four' })).body;
  assert.equal((await pc(`/api/rooms/${four.id}`)).body.maxPeople, 4);
  const asha = await enterPc(made.id, 'Asha');
  const ben = await enterPc(made.id, 'Ben');
  assert.equal(await enterPc(made.id, 'Cara'), 4029);

  let res = await pc(`/api/rooms/${made.id}/edit`, { name: '  Film   night ', maxPeople: 3 });
  assert.deepEqual([res.status, res.body.name, res.body.maxPeople, res.body.over], [200, 'Film night', 3, false]);
  const cara = await enterPc(made.id, 'Cara');
  assert.deepEqual(asha.states.at(-1).room.name, 'Film night');
  res = await pc(`/api/rooms/${made.id}/edit`, { maxPeople: 2 });
  assert.deepEqual([res.body.over, res.body.people], [true, 3]);
  assert.deepEqual([asha, ben, cara].map((w) => w.readyState), [1, 1, 1]);
  assert.equal((await pc(`/api/rooms/${made.id}/edit`, { name: ' ' })).status, 400);
  assert.equal((await pc(`/api/rooms/${made.id}/edit`, { maxPeople: 2.5 })).status, 400);
  assert.equal((await pc(`/api/rooms/${made.id}/edit`, { maxPeople: 500 })).body.maxPeople, 8);
  await pc(`/api/rooms/${made.id}/edit`, { maxPeople: 2 });
  const one = (await pc(`/api/rooms/${made.id}`)).body;
  assert.deepEqual([one.name, one.maxPeople, one.people, one.names, one.canEdit], ['Film night', 2, 3, ['Asha', 'Ben', 'Cara'], true]);

  await stop();
  await start();
  const kept = (await pc('/api/rooms')).body.rooms.find((r) => r.id === made.id);
  assert.deepEqual([kept.name, kept.maxPeople], ['Film night', 2]);
});

test('on the PC: a room with a password is changed only from inside it', async () => {
  const made = await pc('/api/rooms', { name: 'Locked', password: 'open sesame' });
  assert.equal((await pc(`/api/rooms/${made.body.id}/edit`, { name: 'Mine' })).status, 403);
  assert.equal((await pc(`/api/rooms/${made.body.id}`)).body.names, undefined);
  assert.equal((await pc(`/api/rooms/${made.body.id}/edit`, { name: 'Mine' }, made.cookie)).status, 200);
});

// ---------------------------------------------------------- the hosted Sang
const skip = { skip: !sqlite && 'needs node:sqlite (Node 22+)' };

test('hosted: its maker changes a room, the admin only one they can open, others not', skip, async () => {
  const worker = (await import('../worker/src/index.js')).default;
  const { startSession } = await import('../worker/src/auth.js');
  const db = new sqlite.DatabaseSync(':memory:');
  const dir = path.join(root, 'worker', 'migrations');
  for (const f of fs.readdirSync(dir).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  const calls = [];
  const env = {
    DB: { prepare: (sql) => stmt(sql) }, SANG_PUBLIC_URL: 'https://sang.example',
    ROOMS: { idFromName: (n) => n, get: () => ({ fetch: async (r) => { calls.push({ path: new URL(r.url).pathname, max: r.headers.get('X-Sang-Room-Max'), body: r.method === 'POST' ? JSON.parse(await r.text()) : null }); return Response.json({ ok: true, people: 3 }); } }) },
  };
  const who = {};
  for (const [id, name, role] of [[1, 'boss', 'admin'], [2, 'asha', 'user'], [3, 'ben', 'user']]) {
    db.prepare("INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES (?, ?, 'x', 'x', 1, ?, 0)").run(id, name, role);
    who[name] = `sang_session=${await startSession(env, id)}`;
  }
  const call = async (p, as, body, headers = {}) => {
    const res = await worker.fetch(new Request(`https://sang.example${p}`, body === undefined ? { headers: { cookie: who[as], ...headers } } : { method: 'POST', headers: { cookie: who[as], 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, { waitUntil: () => {} });
    return { status: res.status, body: await res.json() };
  };

  const room = (await call('/api/rooms', 'asha', { name: 'Us two', maxPeople: 2 })).body;
  assert.equal(room.maxPeople, 2);
  assert.equal((await call('/api/rooms', 'asha', { name: 'x', maxPeople: '2' })).status, 400);
  const bens = await Promise.all([{}, { maxPeople: null }, { maxPeople: 6 }].map((o) => call('/api/rooms', 'ben', { name: 'Ben', ...o })));
  assert.deepEqual(bens.map((r) => r.body.maxPeople), [4, null, 6]);
  assert.equal((await call('/api/me', 'ben')).body.maxPeople, 8);
  assert.deepEqual((await call('/api/rooms', 'asha')).body.rooms.map((r) => r.maxPeople), [2]);
  assert.deepEqual([(await call(`/api/rooms/${room.id}`, 'asha')).body.canEdit, (await call(`/api/rooms/${room.id}`, 'ben')).body.canEdit], [true, false]);

  const edit = (as, body) => call(`/api/rooms/${room.id}/edit`, as, body);
  assert.equal((await edit('ben', { name: 'Bens' })).status, 403);
  const res = await edit('asha', { name: 'Us', maxPeople: 2 });
  assert.deepEqual([res.status, res.body.over, res.body.people], [200, true, 3]);
  assert.deepEqual(calls.filter((c) => c.path === '/edit').map((c) => c.body), [{ name: 'Us', maxPeople: 2 }], 'the people inside hear it');
  assert.equal((await edit('asha', { maxPeople: 500 })).body.maxPeople, 8);
  assert.equal((await edit('asha', { name: '' })).status, 400);
  assert.equal((await edit('asha', { maxPeople: 2.5 })).status, 400);
  assert.equal((await edit('boss', { maxPeople: 2 })).status, 200);
  assert.equal((await call(`/api/rooms/${room.id}`, 'asha')).body.name, 'Us', 'one changed, the other kept');

  // The room hears its limit from D1 on every join.
  await call(`/ws?room=${room.id}`, 'ben', undefined, { Upgrade: 'websocket' }).catch(() => {});
  assert.equal(calls.filter((c) => c.path === '/ws').at(-1).max, '2');

  // Private: nobody else can change it or tell that it's there.
  await call(`/api/rooms/${room.id}/visibility`, 'asha', { visibility: 'private' });
  assert.deepEqual([(await edit('boss', { name: 'Mine' })).status, (await edit('ben', { name: 'Mine' })).status, (await edit('asha', { name: 'Ours' })).status], [404, 404, 200]);
});

test('hosted: the room keeps its name and limit through hibernation, and tells the people inside', async () => {
  const store = new Map();
  const fake = () => ({ storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); }, delete: async () => {} }, getWebSockets: () => [] });
  const ask = (room, p, headers = {}, body) => room.fetch(new Request(`https://room${p}`, { method: 'POST', headers: { 'X-Sang-Room': 'r1', 'X-Sang-Room-Name': 'Old', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  const room = new Room(fake(), {});
  await room.load('r1', 'Old');
  const got = [];
  room.room.clients.set({ send: (m) => got.push(JSON.parse(m)) }, { id: 1, name: 'asha', account: 'asha', call: null });
  assert.deepEqual(await (await ask(room, '/edit', {}, { name: 'New', maxPeople: 2 })).json(), { ok: true, people: 1 });
  const last = got.filter((m) => m.type === 'state').at(-1).room;
  assert.deepEqual([last.name, last.maxPeople], ['New', 2]);
  await new Promise((r) => setTimeout(r, 1100));      // it saves a second after a change
  const woken = new Room(fake(), {});
  await woken.load();
  assert.deepEqual([woken.room.name, woken.room.maxPeople], ['New', 2]);
  await ask(woken, '/ws', { 'X-Sang-Room-Max': '0' });
  assert.equal(woken.room.maxPeople, null);
});
