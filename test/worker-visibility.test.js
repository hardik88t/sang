// Who sees what on the hosted Sang: rooms, libraries and media are public,
// unlisted or private, and the Worker enforces it (worker/src/access.js).
// Three accounts: the admin (who runs the site), Asha (who owns things) and
// Ben (who shouldn't see them unless Asha lets him).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Room } from '../worker/src/room.js';
const sqlite = await import('node:sqlite').catch(() => null);

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const worker = (await import('../worker/src/index.js')).default;
const skip = { skip: !sqlite && 'needs node:sqlite (Node 22+)' };

function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
const migrations = path.join(root, 'worker', 'migrations');
const migrate = (db, pick = () => true) => {
  for (const f of fs.readdirSync(migrations).sort().filter(pick)) db.exec(fs.readFileSync(path.join(migrations, f), 'utf8'));
};

const FOLDER = 'F'.repeat(28);
const FILM = 'film'.padEnd(28, '0');
const LOOSE = 'loose'.padEnd(28, '1');
let driveUp = true;
const drive = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (!driveUp) return send(404, { error: { code: 404 } });
  if (u.pathname === `/files/${FOLDER}`) return send(200, { name: 'Our films', mimeType: 'application/vnd.google-apps.folder' });
  if (u.pathname === `/files/${FILM}` || u.pathname === `/files/${LOOSE}`) return send(200, { name: 'Moon Walk (2001).mp4', mimeType: 'video/mp4', size: '10', md5Checksum: 'abc' });
  if (u.pathname === '/files' && u.searchParams.get('q').includes(FOLDER)) return send(200, { files: [{ id: FILM, name: 'Moon Walk (2001).mp4', mimeType: 'video/mp4', size: '10' }] });
  return send(404, { error: { code: 404 } });
});

let env, db, admin, asha, ben;
let calls = [];                                   // what the rooms were asked: { room, path, body }
let closed = null;                                // how the last refused socket was closed
before(async () => {
  if (!sqlite) return;
  await new Promise((r) => drive.listen(0, '127.0.0.1', r));
  // Just enough of a Worker's sockets to see a refusal.
  globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = { accept() {}, close: (code, why) => { closed = { code, why }; } }; } };
});
after(() => { delete globalThis.WebSocketPair; if (sqlite) drive.close(); });

beforeEach(async () => {
  if (!sqlite) return;
  driveUp = true;
  calls = [];
  db = new sqlite.DatabaseSync(':memory:');
  migrate(db);
  env = {
    DB: d1(db),
    ROOMS: {
      idFromName: (n) => n,
      get: (room) => ({
        fetch: async (r) => {
          const p = new URL(r.url).pathname;
          calls.push({ room, path: p, body: r.method === 'POST' ? await r.text() : null });
          if (p === '/info') return Response.json({ people: 2, names: ['asha', 'cara'], members: [{ id: 1, name: 'asha' }], watching: 'Secret Film', thumb: 'x', playing: true });
          return Response.json({ ok: true });
        },
      }),
    },
    SANG_SETUP_CODE: 'setup', SANG_SIGNUPS: 'open', SANG_PUBLIC_URL: 'https://sang.example',
    SANG_DRIVE_KEY: 'k', SANG_DRIVE_API: `http://127.0.0.1:${drive.address().port}`,
  };
  const hash = 'x'.repeat(4);
  const add = async (id, name, role) => {
    db.prepare('INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES (?, ?, ?, ?, 1, ?, 0)').run(id, name, hash, hash, role);
    const { startSession } = await import('../worker/src/auth.js');
    return `sang_session=${await startSession(env, id)}`;
  };
  admin = await add(1, 'boss', 'admin');
  asha = await add(2, 'asha', 'user');
  ben = await add(3, 'ben', 'user');
});

function call(p, as, body, headers = {}) {
  const init = body === undefined ? { headers: { cookie: as, ...headers } } : { method: 'POST', headers: { cookie: as, 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  return worker.fetch(new Request(`https://sang.example${p}`, init), env, { waitUntil: () => {} });
}
const get = async (p, as) => (await call(p, as)).json();
const status = async (...a) => (await call(...a)).status;
const roomsOf = async (as) => (await get('/api/rooms', as)).rooms.map((r) => r.name);
const libsOf = async (as) => (await get('/api/libraries', as)).libraries.map((l) => l.name);
const filmsOf = async (as, q = '') => (await get(`/api/movies${q}`, as)).movies.map((m) => m.path).sort();
const newRoom = async (as, body) => (await call('/api/rooms', as, body)).json();
const newLibrary = async (as, name, extra = {}) => {
  const data = await (await call('/api/libraries', as, { name, add: { link: `https://drive.google.com/drive/folders/${FOLDER}` }, ...extra })).json();
  return data.libraries.find((l) => l.name === name);
};
const ownList = async (as, name) => (await (await call('/api/libraries', as, { name })).json()).libraries.find((l) => l.name === name);
// Opening a room's socket: true when it was let in, else the close code.
async function join(id, as) {
  closed = null;
  const n = calls.length;
  await call(`/ws?room=${id}`, as, undefined, { Upgrade: 'websocket' }).catch(() => {});   // Node can't build a 101 answer
  return calls.slice(n).some((c) => c.path === '/ws' && c.room === id) || closed?.code;
}

test('a new room is unlisted: on nobody else’s Home, open by its link, then kept on the Home of who came', skip, async () => {
  const room = await newRoom(asha, { name: 'Film club' });
  assert.equal(room.visibility, 'unlisted');
  assert.deepEqual(await roomsOf(asha), ['Film club']);
  assert.deepEqual(await roomsOf(ben), []);
  assert.deepEqual(await roomsOf(admin), [], 'nor on the admin’s');

  const seen = await get(`/api/rooms/${room.id}`, ben);
  assert.deepEqual([seen.name, seen.visibility, seen.mine], ['Film club', 'unlisted', false]);
  assert.equal(await join(room.id, ben), true);
  assert.deepEqual(await roomsOf(ben), ['Film club']);
  assert.deepEqual(await roomsOf(admin), []);
  assert.equal(await status(`/api/rooms/${room.id}`, ''), 401, 'the link still needs an account');
});

test('a Watch made by pressing Play is unlisted too, while people are in it', skip, async () => {
  const w = await newRoom(asha, { name: 'Quick', ephemeral: true });
  db.prepare("UPDATE rooms SET active_people = 1, active_names = '[\"asha\"]', watching = 'Secret Film' WHERE id = ?").run(w.id);
  assert.deepEqual(await roomsOf(asha), ['Quick']);
  assert.deepEqual(await roomsOf(ben), []);
});

test('a public room is on everyone’s Home', skip, async () => {
  await newRoom(asha, { name: 'Open house', visibility: 'public' });
  const [r] = (await get('/api/rooms', ben)).rooms;
  assert.deepEqual([r.name, r.visibility, r.mine, r.joined, r.by], ['Open house', 'public', false, false, 'asha']);
  assert.equal(await status('/api/rooms', asha, { name: 'X', visibility: 'everyone' }), 400);
});

test('a private room opens for its owner only, and looks the same as one that isn’t there', skip, async () => {
  const room = await newRoom(asha, { name: 'Just me', visibility: 'private' });
  for (const who of [ben, admin]) {
    const res = await call(`/api/rooms/${room.id}`, who);
    const missing = await call('/api/rooms/no-such-room', who);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), await missing.json());
    assert.equal(await status(`/api/movies?room=${room.id}`, who), 404);
    assert.equal(await status(`/api/rooms/${room.id}/pin`, who, { pinned: false }), 404);
    assert.equal(await status(`/api/rooms/${room.id}/libraries`, who, { libraries: null }), 404);
    assert.equal(await status(`/api/rooms/${room.id}/delete`, who, {}), 404);
    assert.equal(await join(room.id, who), 4404);
    assert.deepEqual(await roomsOf(who), []);
  }
  assert.equal(await join(room.id, asha), true);
});

test('making a room private sends everyone else out and off their Home; unlisted again brings it back', skip, async () => {
  const room = await newRoom(asha, { name: 'Film club' });
  await join(room.id, ben);
  assert.equal(await status(`/api/rooms/${room.id}/visibility`, ben, { visibility: 'public' }), 403, 'only the owner chooses');
  assert.equal(await status(`/api/rooms/${room.id}/visibility`, admin, { visibility: 'public' }), 403, 'not the admin either');
  assert.equal(await status(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'nope' }), 400);

  assert.equal(await status(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'private' }), 200);
  assert.deepEqual(calls.filter((c) => c.path === '/only').map((c) => [c.room, JSON.parse(c.body)]), [[room.id, { accounts: ['asha'] }]]);
  assert.deepEqual(await roomsOf(ben), []);
  assert.equal(await join(room.id, ben), 4404);

  await call(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'unlisted' });
  assert.deepEqual(await roomsOf(ben), ['Film club']);
});

test('the room itself: /only closes every connection but the owner’s and the added people’s', async () => {
  const store = new Map();
  const room = new Room({ storage: { get: async (k) => store.get(k), put: async () => {}, delete: async () => {} }, getWebSockets: () => [] }, {});
  await room.load('r1', 'R1');
  const conns = ['asha', 'ben', 'ben', 'cara'].map((account, i) => {
    const ws = { send() {}, close(code) { this.code = code; } };
    room.room.clients.set(ws, { id: i + 1, name: account, account, voice: false, call: null });
    return ws;
  });
  clearTimeout(room.saving);
  await room.fetch(new Request('https://room/only', { method: 'POST', headers: { 'X-Sang-Room': 'r1', 'X-Sang-Room-Name': 'R1' }, body: JSON.stringify({ accounts: ['asha', 'cara'] }) }));
  clearTimeout(room.saving);
  assert.deepEqual(conns.map((c) => c.code), [undefined, 4404, 4404, undefined]);
  assert.deepEqual([...room.room.clients.values()].map((c) => c.account), ['asha', 'cara']);
  // Blocked: that account's connections go, nobody else's.
  await room.fetch(new Request('https://room/block', { method: 'POST', headers: { 'X-Sang-Room': 'r1', 'X-Sang-Room-Name': 'R1' }, body: JSON.stringify({ account: 'cara' }) }));
  clearTimeout(room.saving);
  assert.deepEqual(conns.map((c) => c.code), [undefined, 4404, 4404, 4404]);
});

test('someone added by username opens a private room and has it on their Home; nobody else does, the admin included', skip, async () => {
  const room = await newRoom(asha, { name: 'Just us', visibility: 'private' });
  const people = `/api/rooms/${room.id}/people`;
  const res = await (await call(people, asha, { add: ' @Ben ' })).json();
  assert.deepEqual(res.added, ['ben']);
  assert.equal(await status(people, asha, { add: 'ben' }), 200, 'again is fine');
  assert.deepEqual((await get(`/api/rooms/${room.id}`, asha)).added, ['ben']);

  assert.deepEqual(await roomsOf(ben), ['Just us'], 'before he has ever opened it');
  const his = await get(`/api/rooms/${room.id}`, ben);
  assert.deepEqual([his.name, his.mine, his.by, his.visibility, his.canEdit, 'added' in his], ['Just us', false, 'asha', 'private', false, false]);
  assert.equal(await join(room.id, ben), true);
  assert.equal(await status(`/api/movies?room=${room.id}`, ben), 200);
  assert.deepEqual([await status(`/api/rooms/${room.id}`, admin), await join(room.id, admin)], [404, 4404]);
  assert.deepEqual(await roomsOf(admin), []);
  assert.ok(!(await (await call('/api/admin/overview', admin)).text()).includes('Just us'));

  // Being added changes nothing else: it's still Asha's room.
  assert.equal(await status(people, ben, { add: 'boss' }), 403);
  assert.equal(await status(people, ben, { remove: 'ben' }), 403);
  assert.equal(await status(people, admin, { add: 'boss' }), 404);
  assert.equal(await status(`/api/rooms/${room.id}/visibility`, ben, { visibility: 'public' }), 403);
  assert.equal(await status(`/api/rooms/${room.id}/edit`, ben, { name: 'Bens' }), 403);
  assert.equal(await status(`/api/rooms/${room.id}/delete`, ben, {}), 403);
});

test('adding someone: a plain answer for a name nobody has, for yourself and for nothing typed', skip, async () => {
  const room = await newRoom(asha, { name: 'Just us', visibility: 'private' });
  const people = async (body) => { const r = await call(`/api/rooms/${room.id}/people`, asha, body); return [r.status, (await r.json()).error]; };
  assert.deepEqual(await people({ add: 'nobody' }), [404, 'Nobody here has the username “nobody”']);
  assert.equal((await people({ add: 'Asha' }))[0], 400);
  for (const body of [{ add: '  ' }, {}, { add: 7 }, { add: null }]) assert.equal((await people(body))[0], 400);
  assert.deepEqual((await get(`/api/rooms/${room.id}`, asha)).added, []);
});

test('taken off a private room: out at once and off their Home; making it private keeps the added people in', skip, async () => {
  const room = await newRoom(asha, { name: 'Club' });
  await call(`/api/rooms/${room.id}/people`, asha, { add: 'ben' });
  await join(room.id, ben);
  await join(room.id, admin);
  const only = () => calls.filter((c) => c.path === '/only').map((c) => JSON.parse(c.body).accounts);
  await call(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'private' });
  assert.deepEqual(only(), [['asha', 'ben']]);
  assert.deepEqual([await join(room.id, ben), await join(room.id, admin)], [true, 4404]);

  await call(`/api/rooms/${room.id}/people`, asha, { remove: 'ben' });
  assert.deepEqual(only().at(-1), ['asha']);
  assert.deepEqual([await join(room.id, ben), await roomsOf(ben), await status(`/api/rooms/${room.id}`, ben)], [4404, [], 404]);

  // Unlisted again: not on his Home until he comes by its link.
  await call(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'unlisted' });
  assert.deepEqual(await roomsOf(ben), []);
  // Taking someone off a room that isn't private sends nobody out.
  const n = only().length;
  await call(`/api/rooms/${room.id}/people`, asha, { add: 'ben' });
  await call(`/api/rooms/${room.id}/people`, asha, { remove: 'ben' });
  assert.equal(only().length, n);
});

test('blocked from a room: out at once, and it’s gone for them at every level, by link, list, socket and playlist', skip, async () => {
  const lib = await newLibrary(asha, 'Family');
  const room = await newRoom(asha, { name: 'Club', visibility: 'public', libraries: [lib.id] });
  const blocks = `/api/rooms/${room.id}/blocks`;
  await call(`/api/rooms/${room.id}/people`, asha, { add: 'ben' });
  assert.equal(await join(room.id, ben), true);
  assert.deepEqual([await roomsOf(ben), await status(`/api/film?movie=drive:${FILM}`, ben)], [['Club'], 200]);

  const res = await call(blocks, asha, { add: ' @Ben ' });
  assert.deepEqual([res.status, (await res.json()).blocked], [200, ['ben']]);
  assert.deepEqual(calls.filter((c) => c.path === '/block').map((c) => JSON.parse(c.body)), [{ account: 'ben' }], 'sent out on every device');
  assert.equal(await status(blocks, asha, { add: 'ben' }), 200, 'again is fine');
  const mine = await get(`/api/rooms/${room.id}`, asha);
  assert.deepEqual([mine.blocked, mine.added], [['ben'], []]);
  for (const visibility of ['public', 'unlisted', 'private']) {
    await call(`/api/rooms/${room.id}/visibility`, asha, { visibility });
    assert.deepEqual([await status(`/api/rooms/${room.id}`, ben), await join(room.id, ben), await roomsOf(ben), await status(`/api/movies?room=${room.id}`, ben), await status(`/api/film?movie=drive:${FILM}`, ben)], [404, 4404, [], 404, 404], visibility);
  }
  assert.equal(await status(`/api/rooms/${room.id}/people`, asha, { add: 'ben' }), 400, 'adding doesn’t get past it');
  assert.equal(await status(blocks, ben, { remove: 'ben' }), 404);

  await call(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'public' });
  assert.deepEqual((await (await call(blocks, asha, { remove: 'ben' })).json()).blocked, []);
  assert.deepEqual([await join(room.id, ben), await roomsOf(ben)], [true, ['Club']]);
  await call(blocks, asha, { add: 'ben' });
  await call(`/api/rooms/${room.id}/delete`, asha, {});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_blocks').get().n, 0);
});

test('who may block: the room’s owner and the admin, and never the owner', skip, async () => {
  const room = await newRoom(asha, { name: 'Club', visibility: 'public' });
  const blocks = `/api/rooms/${room.id}/blocks`;
  assert.equal(await status(blocks, ben, { add: 'boss' }), 403);
  assert.equal('blocked' in await get(`/api/rooms/${room.id}`, ben), false, 'others don’t see who is');
  assert.equal(await status(blocks, asha, { add: 'asha' }), 400);
  assert.equal(await status(blocks, admin, { add: 'asha' }), 400);
  assert.equal(await status(blocks, asha, { add: 'nobody' }), 404);
  for (const body of [{ add: ' ' }, {}, { add: 7 }]) assert.equal(await status(blocks, asha, body), 400);
  assert.equal(await status(blocks, asha), 405);
  assert.equal(await status(blocks, admin, { add: 'ben' }), 200);
  assert.deepEqual((await get(`/api/rooms/${room.id}`, admin)).blocked, ['ben']);
  assert.equal(await status(blocks, admin, { remove: 'ben' }), 200);

  // A private room stays closed to the admin, so its blocks do too.
  await call(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'private' });
  assert.equal(await status(blocks, admin, { add: 'ben' }), 404);
});

test('a private room with people added: they see its playlists there only, and its list goes with it', skip, async () => {
  const lib = await newLibrary(asha, 'Family');
  const room = await newRoom(asha, { name: 'Just us', visibility: 'private', libraries: [lib.id] });
  await call(`/api/rooms/${room.id}/people`, asha, { add: 'ben' });
  assert.deepEqual(await filmsOf(ben, `?room=${room.id}`), [`drive:${FILM}`]);
  assert.deepEqual(await libsOf(ben), []);
  await join(room.id, ben);
  assert.equal(await status(`/api/film?movie=drive:${FILM}`, ben), 200);
  await call(`/api/rooms/${room.id}/people`, asha, { remove: 'ben' });
  assert.equal(await status(`/api/film?movie=drive:${FILM}`, ben), 404);
  await call(`/api/rooms/${room.id}/people`, asha, { add: 'ben' });
  await call(`/api/rooms/${room.id}/delete`, asha, {});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_people').get().n, 0);
});

test('a new library is private: nobody else sees it, its films or its name, the admin included', skip, async () => {
  const lib = await newLibrary(asha, 'Family');
  assert.equal(lib.visibility, 'private');
  assert.deepEqual(await libsOf(asha), ['Family']);
  assert.deepEqual(await filmsOf(asha), [`drive:${FILM}`]);
  for (const who of [ben, admin]) {
    assert.deepEqual(await libsOf(who), []);
    const movies = await get('/api/movies', who);
    assert.deepEqual([movies.libraries, movies.movies], [[], []]);
    assert.deepEqual(await filmsOf(who, `?library=${lib.id}`), []);
    for (const action of ['', '/refresh', '/delete', '/forget']) assert.equal(await status(`/api/libraries/${lib.id}${action}`, who, { name: 'Mine' }), 404);
    assert.equal(await status('/api/open', who, { key: lib.share }), 404);
  }
});

test('an unlisted library opens by its link, stays until taken off or made private', skip, async () => {
  const lib = await newLibrary(asha, 'Family', { visibility: 'unlisted' });
  assert.deepEqual(await libsOf(ben), []);
  assert.equal(await status(`/api/libraries/${lib.id}`, ben, { name: 'x' }), 404, 'its id isn’t its link');
  assert.equal(await status('/api/open', '', { key: lib.share }), 401);
  assert.equal(await status('/api/open', ben, { key: 'f'.repeat(24) }), 404);

  const opened = await (await call('/api/open', ben, { key: lib.share })).json();
  assert.deepEqual([opened.kind, opened.id, opened.name], ['library', lib.id, 'Family']);
  const [seen] = opened.libraries;
  assert.deepEqual([seen.mine, seen.owned, seen.by, seen.visibility], [false, false, 'asha', 'unlisted']);
  assert.deepEqual(await filmsOf(ben), [`drive:${FILM}`]);
  assert.deepEqual(await libsOf(admin), []);
  assert.equal(await status(`/api/libraries/${lib.id}`, ben, { visibility: 'public' }), 403);

  await call(`/api/libraries/${lib.id}/forget`, ben, {});
  assert.deepEqual(await libsOf(ben), []);
  await call('/api/open', ben, { key: lib.share });
  await call(`/api/libraries/${lib.id}`, asha, { visibility: 'private' });
  assert.deepEqual(await libsOf(ben), []);
  assert.deepEqual(await filmsOf(ben), []);
});

test('a public library is listed for everyone; hidden films only for whoever manages it', skip, async () => {
  const lib = await newLibrary(asha, 'Classics', { visibility: 'public' });
  assert.deepEqual(await libsOf(ben), ['Classics']);
  assert.deepEqual(await filmsOf(ben), [`drive:${FILM}`]);
  await call(`/api/libraries/${lib.id}`, asha, { hide: `drive:${FILM}` });
  assert.deepEqual(await filmsOf(ben), []);
  assert.deepEqual((await get('/api/libraries', ben)).libraries[0].hidden, []);
  assert.deepEqual(await filmsOf(asha), [`drive:${FILM}`]);
  assert.equal(await status(`/api/libraries/${lib.id}`, admin, { visibility: 'private' }), 403, 'the admin may tidy a public library, not change who sees it');
});

test('a room shares a private library only when its owner put it there', skip, async () => {
  const lib = await newLibrary(asha, 'Family');
  const bens = await newLibrary(ben, 'Bens');

  // Nothing chosen: each person in the room sees their own.
  const plain = await newRoom(asha, { name: 'Plain' });
  assert.deepEqual((await get(`/api/movies?room=${plain.id}`, ben)).libraries.map((l) => l.name), ['Bens']);
  assert.deepEqual((await get(`/api/movies?room=${plain.id}`, asha)).libraries.map((l) => l.name), ['Family']);

  // Asha shares hers with the room: Ben sees it there, and nowhere else.
  const room = await newRoom(asha, { name: 'Club', libraries: [lib.id, bens.id] });
  assert.deepEqual((await get(`/api/rooms/${room.id}`, asha)).libraries, [lib.id], 'someone else’s private library can’t be put in');
  assert.deepEqual((await get(`/api/movies?room=${room.id}`, ben)).libraries.map((l) => l.name), ['Family']);
  assert.deepEqual(await filmsOf(ben, `?room=${room.id}`), [`drive:${FILM}`]);
  assert.deepEqual(await libsOf(ben), ['Bens']);
  assert.equal(await status(`/api/rooms/${room.id}/libraries`, admin, { libraries: null }), 403);

  // An id left in a room that isn't its owner's shows nothing to others.
  const other = await newRoom(ben, { name: 'Bens room' });
  db.prepare('UPDATE rooms SET libraries = ? WHERE id = ?').run(JSON.stringify([lib.id]), other.id);
  assert.deepEqual((await get(`/api/rooms/${other.id}`, ben)).libraries, []);
  assert.deepEqual(await filmsOf(ben, `?room=${other.id}`), []);
  assert.deepEqual((await get(`/api/movies?room=${other.id}`, admin)).libraries, []);
});

test('a room in use hears when a library in it changes hands or goes', skip, async () => {
  const lib = await newLibrary(asha, 'Family');
  const busy = await newRoom(asha, { name: 'Busy', libraries: [lib.id] });
  await newRoom(asha, { name: 'Quiet', libraries: [lib.id] });
  db.prepare('UPDATE rooms SET active_people = 1 WHERE id = ?').run(busy.id);
  calls = [];
  await call(`/api/libraries/${lib.id}`, asha, { visibility: 'unlisted' });
  await call(`/api/libraries/${lib.id}/delete`, asha, {});
  assert.deepEqual(calls.filter((c) => c.path === '/library').map((c) => c.room), [busy.id, busy.id]);
  assert.deepEqual((await get(`/api/movies?room=${busy.id}`, ben)).libraries, [], 'left with none, it doesn’t open up to everything');
});

test('your media: private, then unlisted by link, then public; in a library it follows the library', skip, async () => {
  let data = await (await call('/api/media', asha, { link: 'https://cdn.example/trips/Goa.mp4', title: 'Goa' })).json();
  const item = data.media[0];
  assert.deepEqual([item.visibility, item.owned], ['private', true]);
  const shared = async (as) => (await get('/api/libraries', as)).shared.map((m) => m.name);
  assert.deepEqual(await shared(ben), []);
  assert.equal(await status('/api/open', ben, { key: item.share }), 404);
  assert.equal(await status(`/api/media/${item.mediaId}`, ben, { visibility: 'public' }), 404);
  assert.equal(await status(`/api/media/${item.mediaId}/delete`, admin, {}), 404);

  await call(`/api/media/${item.mediaId}`, asha, { visibility: 'unlisted' });
  assert.deepEqual(await shared(ben), []);
  await call('/api/open', ben, { key: item.share });
  assert.deepEqual(await shared(ben), ['Goa']);
  assert.deepEqual((await get('/api/movies', ben)).movies[0].in.map((w) => w.lib), ['@shared']);
  assert.deepEqual(await shared(admin), []);
  assert.equal(await status(`/api/media/${item.mediaId}`, ben, { visibility: 'public' }), 403);
  await call(`/api/media/${item.mediaId}/forget`, ben, {});
  assert.deepEqual(await shared(ben), []);

  await call(`/api/media/${item.mediaId}`, asha, { visibility: 'public' });
  assert.deepEqual(await shared(admin), ['Goa']);
  assert.deepEqual(await shared(asha), [], 'your own aren’t listed twice');

  // Into a private library: nobody else sees it any more, by link or otherwise.
  const lib = await ownList(asha, 'Trips');
  assert.equal(await status(`/api/libraries/${lib.id}`, asha, { add: { media: item.mediaId } }), 200);
  assert.deepEqual(await shared(admin), []);
  assert.equal(await status('/api/open', ben, { key: item.share }), 404);
  assert.equal(await status(`/api/media/${item.mediaId}`, asha, { visibility: 'public' }), 400);
});

test('nobody can put someone else’s item in a library, not even the admin', skip, async () => {
  const data = await (await call('/api/media', asha, { link: 'https://cdn.example/Goa.mp4', visibility: 'public' })).json();
  const lib = await ownList(admin, 'Admin lib');
  assert.equal(await status(`/api/libraries/${lib.id}`, admin, { add: { media: data.media[0].mediaId } }), 404);
});

test('a Drive video is looked up only for someone who can see it somewhere', skip, async () => {
  const film = `/api/film?movie=drive:${FILM}`;
  const lib = await newLibrary(asha, 'Family');
  assert.equal(await status(film, asha), 200);
  assert.equal(await status(film, ben), 404);
  assert.equal(await status(film, admin), 404);

  // Shared in a room Ben has been in, until that room is private.
  const room = await newRoom(asha, { name: 'Club', libraries: [lib.id] });
  assert.equal(await status(film, ben), 404);
  await join(room.id, ben);
  assert.equal(await status(film, ben), 200);
  await call(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'private' });
  assert.equal(await status(film, ben), 404);

  // One he has watched stays in his Continue watching, so it can be saved from there.
  await call('/api/progress', ben, { movie: `drive:${LOOSE}`, title: 'Moon', pos: 60 });
  assert.equal(await status(`/api/film?movie=drive:${LOOSE}`, ben), 200);
  assert.equal(await status(`/api/film?movie=drive:${LOOSE}`, asha), 404);
});

test('a folder no longer shared on Drive doesn’t open for a new person from our copy', skip, async () => {
  await newLibrary(asha, 'Family');
  driveUp = false;
  assert.equal(await status('/api/libraries', ben, { name: 'Copy', add: { link: `https://drive.google.com/drive/folders/${FOLDER}` } }), 400);
  assert.deepEqual(await filmsOf(asha), [`drive:${FILM}`], 'whoever had it keeps the list');
});

test('Continue watching is each person’s own', skip, async () => {
  await call('/api/progress', asha, { movie: `drive:${FILM}`, title: 'Moon Walk', pos: 60 });
  assert.equal((await get('/api/movies', asha)).recent.length, 1);
  assert.deepEqual((await get('/api/movies', ben)).recent, []);
  assert.deepEqual((await get('/api/movies', admin)).recent, []);
});

test('the admin page: other people’s unlisted and private rooms show no name, link, people or film, and can still be closed', skip, async () => {
  const secret = await newRoom(asha, { name: 'Surprise party', visibility: 'private' });
  await newRoom(asha, { name: 'Film club' });
  await newRoom(asha, { name: 'Open house', visibility: 'public' });
  const own = await newRoom(admin, { name: 'Mine', visibility: 'private' });
  const text = await (await call('/api/admin/overview', admin)).text();
  for (const word of ['Surprise', 'surprise', secret.id, 'Film club', 'film-club']) assert.ok(!text.includes(word), word);
  const { rooms } = JSON.parse(text);
  const hidden = rooms.find((r) => r.name === 'Private room');
  assert.deepEqual([hidden.concealed, hidden.by, hidden.people, hidden.names, hidden.members, hidden.watching], [true, 'asha', 2, [], [], null]);
  assert.ok(rooms.some((r) => r.name === 'Open house' && r.watching === 'Secret Film'));
  assert.ok(rooms.some((r) => r.id === own.id && r.name === 'Mine'));

  assert.equal(await status(`/api/admin/rooms/${secret.id}/kick`, admin, { id: 1 }), 404);
  assert.equal(await status(`/api/admin/rooms/${secret.id}/close`, admin, {}), 404);
  assert.equal(await status(`/api/admin/rooms/${encodeURIComponent(hidden.id)}/close`, ben, {}), 403);
  assert.equal(await status(`/api/rooms/${encodeURIComponent(hidden.id)}`, admin), 404, 'the handle doesn’t open it');
  assert.equal(await status(`/api/admin/rooms/${encodeURIComponent(hidden.id)}/close`, admin, {}), 200);
  assert.ok(!(await roomsOf(asha)).includes('Surprise party'));
});

test('if the database can’t answer, Home fails: it never falls back to every room', skip, async () => {
  await newRoom(asha, { name: 'Film club' });
  const prepare = env.DB.prepare;
  env.DB.prepare = (sql) => (sql.includes('owner_name FROM rooms') ? { bind: () => ({ all: async () => { throw new Error('D1 is down'); } }) } : prepare(sql));
  await assert.rejects(call('/api/rooms', ben));
});

test('migration 0006: everything that exists comes through, owned by who made it', skip, async () => {
  const old = new sqlite.DatabaseSync(':memory:');
  migrate(old, (f) => f < '0006');
  old.exec(`INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES (1, 'boss', 'h', 's', 1, 'admin', 0), (2, 'asha', 'h', 's', 1, 'user', 0), (3, 'ben', 'h', 's', 1, 'user', 0);
    INSERT INTO libraries (id, name, owner_id, created_at) VALUES ('films', 'Films', 1, 0), ('ashas', 'Ashas', 2, 0);
    INSERT INTO media (id, owner_id, kind, ref, title, created_at) VALUES ('m1', 1, 'youtube', 'aaaaaaaaaaa', 'One', 0), ('m2', 1, 'link', 'https://x.example/a.mp4', 'Two', 0);
    INSERT INTO library_items (library_id, media_id, position, added_at) VALUES ('films', 'm1', 0, 0);
    INSERT INTO rooms (id, name, owner_id, created_at, last_used_at, libraries, active_people, active_names) VALUES
      ('all-abcdefgh', 'All', 1, 0, 0, NULL, 2, '["boss","ben"]'),
      ('some-abcdefgh', 'Some', 1, 0, 0, '["films","ashas"]', 0, '[]'),
      ('odd-abcdefgh', 'Odd', 2, 0, 0, NULL, 0, 'not json');`);
  migrate(old, (f) => f >= '0006');
  const rows = (sql) => old.prepare(sql).all().map((r) => ({ ...r }));
  assert.deepEqual(rows('SELECT name, visibility, libraries FROM rooms ORDER BY name'), [
    { name: 'All', visibility: 'unlisted', libraries: null }, { name: 'Odd', visibility: 'unlisted', libraries: null }, { name: 'Some', visibility: 'unlisted', libraries: '["films","ashas"]' },
  ]);
  for (const t of ['libraries', 'media']) {
    const all = rows(`SELECT visibility, share_key FROM ${t}`);
    assert.equal(all.length, 2);
    assert.ok(all.every((r) => r.visibility === 'private' && /^[a-f0-9]{24}$/.test(r.share_key)));
    assert.equal(new Set(all.map((r) => r.share_key)).size, 2);
  }
  assert.deepEqual(rows('SELECT user_id, kind, item_id FROM opened'), [{ user_id: 3, kind: 'room', item_id: 'all-abcdefgh' }]);
  assert.throws(() => old.exec("UPDATE rooms SET visibility = 'everyone'"));

  // The owner still has all of it; the others only what's theirs.
  env.DB = d1(old);
  const { startSession } = await import('../worker/src/auth.js');
  const [a, b, c] = await Promise.all([1, 2, 3].map(async (id) => `sang_session=${await startSession(env, id)}`));
  assert.deepEqual((await roomsOf(a)).sort(), ['All', 'Some']);
  assert.deepEqual(await libsOf(a), ['Films']);
  assert.deepEqual((await get('/api/libraries', a)).media.map((m) => [m.name, m.lists]).sort(), [['One', ['films']], ['Two', []]]);
  assert.deepEqual((await get('/api/movies?room=some-abcdefgh', a)).libraries.map((l) => l.name), ['Films']);
  assert.deepEqual([await roomsOf(b), await libsOf(b)], [['Odd'], ['Ashas']]);
  assert.deepEqual([await roomsOf(c), await libsOf(c)], [['All'], []]);
  // In his room, his library is still shared with whoever comes by its link.
  assert.deepEqual((await get('/api/movies?room=some-abcdefgh', c)).libraries.map((l) => l.name), ['Films']);
});

// Helper: minimal in-memory R2 bucket for audio track visibility tests.
function memoryBucket() {
  const store = new Map();
  return {
    store,
    async put(key, bytes) {
      const buf = Buffer.from(bytes instanceof Uint8Array ? bytes : await new Response(bytes).arrayBuffer());
      store.set(key, buf);
    },
    async head(key) {
      const buf = store.get(key);
      return buf ? { key, size: buf.length } : null;
    },
    async get(key, opts) {
      const buf = store.get(key);
      if (!buf) return null;
      const slice = opts?.range
        ? buf.subarray(opts.range.offset, opts.range.offset + opts.range.length)
        : buf;
      return { key, size: buf.length, body: new Response(slice).body };
    },
    async delete(keys) {
      for (const k of [].concat(keys)) store.delete(k);
    },
  };
}

function uploadAudioReq(mediaId, as, bytes = new Uint8Array([1, 2, 3, 4]), { name = 'dub.mp3', label = 'Hindi dub', type = 'audio/mpeg' } = {}) {
  const q = new URLSearchParams({ name, label });
  return worker.fetch(new Request(`https://sang.example/api/media/${mediaId}/audio?${q}`, {
    method: 'POST',
    headers: { cookie: as, 'Content-Type': type },
    body: bytes,
  }), env, { waitUntil: () => {} });
}

test('video details and audio tracks: private item is 404 for both another person and the admin', skip, async () => {
  env.FILMS = memoryBucket();
  const { encodeVideoKey } = await import('../audio-format.js');
  const added = await (await call('/api/media', asha, { link: 'https://cdn.example/private/Clip.mp4', title: 'Private Clip' })).json();
  const item = added.media[0];
  const encodedKey = encodeVideoKey(`url:${item.id}`);

  // Seed a YouTube item directly so no network oEmbed lookup runs.
  db.prepare('INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('ytpriv01', 2, 'youtube', 'testVid0001', 'Private YT', '{}', Date.now(), 'private', 'a'.repeat(24));
  const ytEncoded = encodeVideoKey('yt:testVid0001');

  const upRes = await uploadAudioReq('ytpriv01', asha, new Uint8Array([0x49, 0x44, 0x33, 0, 0, 0, 0, 0]), { name: 'alt.mp3', label: 'Alt dub' });
  assert.equal(upRes.status, 201);
  const { track } = await upRes.json();

  // Owner reads both cleanly (and GET /api/video never starts a copy).
  assert.equal(await status(`/api/video?id=${item.mediaId}`, asha), 200);
  assert.equal(await status(`/api/video?id=${encodedKey}`, asha), 200);
  assert.equal(await status('/api/video?id=ytpriv01', asha), 200);
  assert.equal(await status(`/api/video?id=${ytEncoded}`, asha), 200);
  assert.equal(await status('/api/media/ytpriv01/audio', asha), 200);
  assert.equal(await status(`/api/media/ytpriv01/audio/${track.id}`, asha), 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM copies').get().n, 0);

  // Neither Ben nor Admin may read, stream, upload, or delete.
  for (const who of [ben, admin]) {
    assert.equal(await status(`/api/video?id=${item.mediaId}`, who), 404);
    assert.equal(await status(`/api/video?id=${encodedKey}`, who), 404);
    assert.equal(await status('/api/video?id=ytpriv01', who), 404);
    assert.equal(await status(`/api/video?id=${ytEncoded}`, who), 404);
    assert.equal(await status('/api/media/ytpriv01/audio', who), 404);
    assert.equal(await status(`/api/media/ytpriv01/audio/${track.id}`, who), 404);
    assert.equal((await uploadAudioReq('ytpriv01', who)).status, 404);
    assert.equal(await status(`/api/media/ytpriv01/audio/${track.id}/delete`, who, {}), 404);
    const delRes = await worker.fetch(new Request(`https://sang.example/api/media/ytpriv01/audio/${track.id}`, {
      method: 'DELETE',
      headers: { cookie: who },
    }), env, { waitUntil: () => {} });
    assert.equal(delRes.status, 404);
  }
});

test('video details and audio tracks: unlisted and public visibility enforced for Ben and admin', skip, async () => {
  env.FILMS = memoryBucket();
  const shareKey = 'b'.repeat(24);
  db.prepare('INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('ytunl001', 2, 'youtube', 'testVid0002', 'Unlisted YT', '{}', Date.now(), 'unlisted', shareKey);
  const { track } = await (await uploadAudioReq('ytunl001', asha, new Uint8Array([1, 2, 3, 4, 5, 6]))).json();

  // Before opening share link: 404 for both Ben and Admin.
  for (const who of [ben, admin]) {
    assert.equal(await status('/api/video?id=ytunl001', who), 404);
    assert.equal(await status('/api/media/ytunl001/audio', who), 404);
    assert.equal(await status(`/api/media/ytunl001/audio/${track.id}`, who), 404);
    assert.equal((await uploadAudioReq('ytunl001', who)).status, 404);
    assert.equal(await status(`/api/media/ytunl001/audio/${track.id}/delete`, who, {}), 404);
  }

  // Ben opens share link: Ben can read/stream (200) but never upload/delete (403). Admin stays 404.
  await call('/api/open', ben, { key: shareKey });
  assert.equal(await status('/api/video?id=ytunl001', ben), 200);
  assert.equal(await status('/api/media/ytunl001/audio', ben), 200);
  assert.equal(await status(`/api/media/ytunl001/audio/${track.id}`, ben), 200);
  assert.equal((await uploadAudioReq('ytunl001', ben)).status, 403);
  assert.equal(await status(`/api/media/ytunl001/audio/${track.id}/delete`, ben, {}), 403);
  assert.equal(await status('/api/video?id=ytunl001', admin), 404);
  assert.equal(await status('/api/media/ytunl001/audio', admin), 404);
  assert.equal(await status(`/api/media/ytunl001/audio/${track.id}`, admin), 404);

  // Public: both Ben and Admin can read/stream (200) but never upload/delete (403).
  await call('/api/media/ytunl001', asha, { visibility: 'public' });
  for (const who of [ben, admin]) {
    assert.equal(await status('/api/video?id=ytunl001', who), 200);
    assert.equal(await status('/api/media/ytunl001/audio', who), 200);
    assert.equal(await status(`/api/media/ytunl001/audio/${track.id}`, who), 200);
    assert.equal((await uploadAudioReq('ytunl001', who)).status, 403);
    assert.equal(await status(`/api/media/ytunl001/audio/${track.id}/delete`, who, {}), 403);
  }
});

test('video details and audio tracks follow playlist visibility and room streaming checks', skip, async () => {
  env.FILMS = memoryBucket();
  const lib = await ownList(asha, 'Secret List');
  const added = await (await call('/api/media', asha, { link: 'https://cdn.example/list/Clip.mp4', title: 'List Clip' })).json();
  const mediaId = added.media[0].mediaId;
  await call(`/api/libraries/${lib.id}`, asha, { add: { media: mediaId } });
  const { track } = await (await uploadAudioReq(mediaId, asha, new Uint8Array([9, 8, 7, 6]))).json();

  // Private playlist: 404 for Ben and Admin.
  for (const who of [ben, admin]) {
    assert.equal(await status(`/api/video?id=${mediaId}`, who), 404);
    assert.equal(await status(`/api/media/${mediaId}/audio`, who), 404);
    assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}`, who), 404);
  }

  // Public playlist: 200 read/stream for Ben and Admin, 403 upload/delete.
  await call(`/api/libraries/${lib.id}`, asha, { visibility: 'public' });
  for (const who of [ben, admin]) {
    assert.equal(await status(`/api/video?id=${mediaId}`, who), 200);
    assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}`, who), 200);
    assert.equal((await uploadAudioReq(mediaId, who)).status, 403);
    assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}/delete`, who, {}), 403);
  }

  // Back to private playlist: room streaming allows Ben inside Asha's room while playing that track,
  // refuses when room is private (not added), blocked, or not playing that track; Admin gets 404 on private room.
  await call(`/api/libraries/${lib.id}`, asha, { visibility: 'private' });
  const room = await newRoom(asha, { name: 'Watch Room', visibility: 'unlisted' });
  let playingTrackId = track.id;
  env.ROOMS = {
    idFromName: (n) => n,
    get: () => ({
      fetch: async (r) => {
        const u = new URL(r.url);
        if (u.pathname === '/has-audio') return Response.json({ ok: u.searchParams.get('track') === playingTrackId });
        return Response.json({ ok: true });
      },
    }),
  };
  assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}?room=${room.id}`, ben), 200);
  playingTrackId = '0'.repeat(16);
  assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}?room=${room.id}`, ben), 404);
  playingTrackId = track.id;
  await call(`/api/rooms/${room.id}/blocks`, asha, { add: 'ben' });
  assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}?room=${room.id}`, ben), 404);
  await call(`/api/rooms/${room.id}/blocks`, asha, { remove: 'ben' });
  await call(`/api/rooms/${room.id}/visibility`, asha, { visibility: 'private' });
  assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}?room=${room.id}`, ben), 404);
  assert.equal(await status(`/api/media/${mediaId}/audio/${track.id}?room=${room.id}`, admin), 404);
});
