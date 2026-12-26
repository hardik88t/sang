// A room's own rules (calls, chat, how many on a call): they only narrow what the
// site lets every room do, count at once for the people inside, and are changed
// only by those who may change the room.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createRoomEngine, makeRoom, cleanRules, readRules } from '../room.js';
import { Room } from '../worker/src/room.js';
const sqlite = await import('node:sqlite').catch(() => null);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// ---------------------------------------------------------------- the engine
function engineRoom(rules, site = {}) {
  let nextId = 1;
  const engine = createRoomEngine({
    send: (c, m) => c.got.push(m), close: () => {},
    settings: () => ({ maxPeople: 8, callMax: 4, ...site }), media: () => null, title: () => '', canSelect: () => true,
  });
  const room = makeRoom({ id: 'r', name: 'R', rules });
  const enter = (name) => {
    const c = { got: [], me: { id: nextId++, address: name } };
    c.say = (msg) => engine.handle(room, c, c.me, msg);
    c.last = (type) => c.got.filter((m) => m.type === type).at(-1);
    engine.connect(room, c, c.me);
    c.say({ type: 'hello', name });
    return c;
  };
  return { engine, room, enter };
}

test('rules are read and changed only as what they are', () => {
  const site = { callMax: 4 };
  assert.deepEqual(cleanRules({ chat: false, videoCalls: true, callMax: 2 }, site), { chat: false, videoCalls: null, callMax: 2 });
  assert.deepEqual([4, 9, null].map((callMax) => cleanRules({ callMax }, site)), Array(3).fill({ callMax: null }), 'as many as the site: no rule');
  for (const bad of [null, [], 'x', { chat: 'no' }, { callMax: 2.5 }, { callMax: '3' }, { uploads: true }, { maxPeople: 50 }]) assert.equal(cleanRules(bad, site), undefined);
  assert.deepEqual(readRules('{"chat":false,"callMax":1,"videoCalls":true,"x":1}'), { chat: false });
  assert.deepEqual([null, undefined, '', 'nope', 3].map(readRules), Array(5).fill({}));
});

test('chat and calls off in one room are refused there', () => {
  const { room, enter } = engineRoom({ chat: false, videoCalls: false });
  const a = enter('asha');
  a.say({ type: 'chat', text: 'hello' });
  assert.match(a.last('error').text, /Chat is off in this room/);
  assert.equal(room.chat.some((m) => m.text === 'hello'), false);
  a.say({ type: 'call', on: true });
  assert.match(a.last('error').text, /calls are off in this room/);
  a.say({ type: 'voice', on: true });
  assert.deepEqual([a.me.call, a.me.voice], [null, false]);
  assert.deepEqual([a.last('state').features.chat, a.last('state').features.calls], [false, false]);
  a.say({ type: 'react', emoji: '🎉' });
  assert.equal(a.last('react').emoji, '🎉', 'reactions stay');
});

test('a room can’t do more than the site', () => {
  const { engine, room, enter } = engineRoom({ videoCalls: true, callMax: 8 }, { videoCalls: false, chat: false, callMax: 3 });
  const a = enter('asha');
  a.say({ type: 'chat', text: 'hello' });
  assert.match(a.last('error').text, /in this Sang/);
  assert.deepEqual([engine.features(room).calls, engine.features(room).callMax], [false, 3]);
});

test('turning calls off ends the call at once; a smaller call sends nobody out', () => {
  const { engine, room, enter } = engineRoom();
  const [a, b, c] = ['asha', 'ben', 'cara'].map(enter);
  for (const x of [a, b]) x.say({ type: 'call', on: true });
  engine.edit(room, { rules: { callMax: 2 } });
  assert.ok(a.me.call && b.me.call);
  c.say({ type: 'call', on: true });
  assert.equal(c.last('call-full').max, 2);
  engine.edit(room, { rules: { videoCalls: false } });
  assert.deepEqual([a.me.call, b.me.call], [null, null]);
  assert.equal(c.last('state').features.calls, false);
  assert.match(room.chat.at(-1).text, /Calls are off in this room now/);
  const said = room.chat.length;
  engine.edit(room, { rules: { videoCalls: false } });
  engine.edit(room, { name: 'R' });
  assert.equal(room.chat.length, said, 'nothing changed, nothing said');
  engine.edit(room, { rules: {} });
  assert.equal(c.last('state').features.calls, true);
});

// ------------------------------------------------------------- the PC's Sang
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-rules-'));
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
const pc = async (p, body) => {
  const res = await fetch(`http://127.0.0.1:${PORT}${p}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test('on the PC: rules count at once, one change keeps the others, and they last over a restart', async () => {
  const { id } = (await pc('/api/rooms', { name: 'Quiet' })).body;
  const other = (await pc('/api/rooms', { name: 'Loud' })).body.id;
  const got = [];
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${id}`);
  await new Promise((resolve) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', name: 'Asha' })));
    ws.on('message', (d) => { const m = JSON.parse(d); got.push(m); if (m.type === 'welcome') resolve(); });
  });
  assert.deepEqual((await pc(`/api/rooms/${id}/edit`, { rules: { chat: false } })).body.rules, { chat: false });
  const res = await pc(`/api/rooms/${id}/edit`, { rules: { callMax: 2 } });
  assert.deepEqual([res.body.rules, res.body.name, res.body.maxPeople], [{ chat: false, callMax: 2 }, 'Quiet', 4]);
  assert.equal((await pc(`/api/rooms/${id}/edit`, { rules: { chat: 'off' } })).status, 400);
  await new Promise((resolve) => {
    ws.on('message', (d) => { if (JSON.parse(d).type === 'error') resolve(); });
    ws.send(JSON.stringify({ type: 'chat', text: 'hello' }));
  });
  const last = got.filter((m) => m.type === 'state').at(-1);
  assert.deepEqual([last.features.chat, last.callMax], [false, 2]);
  ws.close();

  await stop();
  await start();
  const one = (await pc(`/api/rooms/${id}`)).body;
  assert.deepEqual([one.rules, one.site], [{ chat: false, callMax: 2 }, { videoCalls: true, chat: true, callMax: 4, maxPeople: 8 }]);
  assert.deepEqual((await pc(`/api/rooms/${other}`)).body.rules, {}, 'only that room');
});

// ---------------------------------------------------------- the hosted Sang
const skip = { skip: !sqlite && 'needs node:sqlite (Node 22+)' };

test('hosted: its maker and the admin set a room’s rules, nobody else sees or changes them', skip, async () => {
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
    ROOMS: { idFromName: (n) => n, get: () => ({ fetch: async (r) => { calls.push({ path: new URL(r.url).pathname, rules: r.headers.get('X-Sang-Room-Rules'), body: r.method === 'POST' ? JSON.parse(await r.text() || 'null') : null }); return Response.json({ ok: true, people: 1 }); } }) },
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
  const { id } = (await call('/api/rooms', 'asha', { name: 'Us' })).body;
  const edit = (as, rules) => call(`/api/rooms/${id}/edit`, as, { rules });

  assert.equal((await edit('ben', { chat: false })).status, 403);
  assert.equal((await edit('asha', { chat: 0 })).status, 400);
  assert.equal((await edit('asha', null)).status, 400);
  assert.equal(calls.filter((c) => c.path === '/edit').length, 0);
  assert.deepEqual((await edit('asha', { chat: false })).body.rules, { chat: false });
  assert.deepEqual((await edit('boss', { callMax: 2 })).body.rules, { chat: false, callMax: 2 });
  assert.deepEqual(calls.at(-1).body.rules, { chat: false, callMax: 2 }, 'the people inside hear all of it');
  assert.deepEqual((await edit('asha', { chat: true })).body.rules, { callMax: 2 });

  const mine = (await call(`/api/rooms/${id}`, 'asha')).body;
  assert.deepEqual([mine.rules, mine.site], [{ callMax: 2 }, { videoCalls: true, chat: true, callMax: 4, maxPeople: 8 }]);
  const theirs = (await call(`/api/rooms/${id}`, 'ben')).body;
  assert.deepEqual([theirs.rules, theirs.site], [undefined, undefined]);

  await call(`/ws?room=${id}`, 'ben', undefined, { Upgrade: 'websocket' }).catch(() => {});
  assert.equal(calls.filter((c) => c.path === '/ws').at(-1).rules, '{"callMax":2}', 'the room hears them on every join');
});

test('hosted: the room keeps its rules through hibernation, within the admin’s switches', async () => {
  const store = new Map();
  const fake = () => ({ storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); }, delete: async () => {} }, getWebSockets: () => [] });
  const ask = (room, p, headers = {}, body) => room.fetch(new Request(`https://room${p}`, { method: 'POST', headers: { 'X-Sang-Room': 'r1', 'X-Sang-Room-Name': 'R1', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  const room = new Room(fake(), {});
  await ask(room, '/edit', {}, { name: 'R1', rules: { chat: false, callMax: 3 } });
  await new Promise((r) => setTimeout(r, 1100));      // it saves a second after a change
  const woken = new Room(fake(), {});
  await woken.load();
  const f = () => { const { chat, calls, callMax } = woken.engine.features(woken.room); return { chat, calls, callMax }; };
  assert.deepEqual(f(), { chat: false, calls: true, callMax: 3 });
  await ask(woken, '/switches', { 'X-Sang-Switches': '{"callMax":2,"videoCalls":false}' });
  assert.deepEqual(f(), { chat: false, calls: false, callMax: 2 });
  // On a join, the rules as the database has them count.
  await ask(woken, '/ws', { 'X-Sang-Switches': '{}', 'X-Sang-Room-Rules': '{}' });
  assert.deepEqual(f(), { chat: true, calls: true, callMax: 4 });
});
