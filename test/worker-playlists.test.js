// The Library on the hosted Sang: every link played and every video watched
// becomes a media item of the person who did it, once, and theirs alone.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Room } from '../worker/src/room.js';
const sqlite = await import('node:sqlite').catch(() => null);

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const worker = (await import('../worker/src/index.js')).default;
const { startSession } = await import('../worker/src/auth.js');
const skip = { skip: !sqlite && 'needs node:sqlite (Node 22+)' };

function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  return { prepare: (sql) => stmt(sql) };
}
const dir = path.join(root, 'worker', 'migrations');
const migrate = (db, pick = () => true) => {
  for (const f of fs.readdirSync(dir).sort().filter(pick)) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
};
const USERS = `INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES
  (1, 'boss', 'h', 's', 1, 'admin', 0), (2, 'asha', 'h', 's', 1, 'user', 0), (3, 'ben', 'h', 's', 1, 'user', 0)`;

const YT = 'abcdefghij1';
const FOLDER = 'F'.repeat(28);
const IN_FOLDER = 'infolder'.padEnd(28, '0');
const LOOSE = 'loose'.padEnd(28, '1');
const LINK = 'https://cdn.example/show/Clip.mp4';

let env, db, admin, asha, ben, waiting;
const realFetch = globalThis.fetch;
beforeEach(async () => {
  if (!sqlite) return;
  db = new sqlite.DatabaseSync(':memory:');
  migrate(db);
  db.exec(USERS);
  waiting = [];
  env = {
    DB: d1(db), SANG_PUBLIC_URL: 'https://sang.example', SANG_DRIVE_KEY: 'k',
    ROOMS: { idFromName: (n) => n, get: () => ({ fetch: async () => Response.json({ ok: true }) }) },
  };
  [admin, asha, ben] = await Promise.all([1, 2, 3].map(async (id) => `sang_session=${await startSession(env, id)}`));
  // YouTube, Drive and the video's own site, as far as a room asks them.
  globalThis.fetch = async (u) => {
    const at = new URL(u.url || u);
    if (at.hostname.endsWith('youtube.com')) return Response.json({ title: 'Moon landing' });
    if (at.hostname.endsWith('googleapis.com')) return Response.json({ name: 'Moon Walk.mp4', mimeType: 'video/mp4', size: '10', md5Checksum: 'abc' });
    return new Response('x', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const call = (p, as, body) => worker.fetch(new Request(`https://sang.example${p}`, body === undefined
  ? { headers: { cookie: as } }
  : { method: 'POST', headers: { cookie: as, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, { waitUntil: () => {} });
const get = async (p, as) => (await call(p, as)).json();
const library = async (as) => (await get('/api/libraries', as)).media;
const names = async (as) => (await library(as)).map((m) => m.name).sort();
const recent = async (as) => (await get('/api/movies', as)).recent.map((r) => r.movie);

// A room with these people in it, and what each was sent.
async function roomWith(...accounts) {
  const store = new Map();
  const state = { storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); } }, waitUntil: (p) => waiting.push(p) };
  const room = new Room(state, env);
  await room.load('r1', 'R1');
  const people = accounts.map((account, i) => {
    const sent = [];
    const ws = { send: (m) => sent.push(JSON.parse(m)), close() {} };
    room.room.clients.set(ws, { id: i + 1, name: account, account, voice: false, call: null });
    return { ws, sent, play: async (url, extra = {}) => { await room.webSocketMessage(ws, JSON.stringify({ type: 'link', url, ...extra })); await Promise.all(waiting); } };
  });
  return { room, people };
}

test('a link played in a room becomes a media item of whoever played it, and of nobody else', skip, async () => {
  const { room, people: [a, b] } = await roomWith('asha', 'ben');
  await a.play(`https://youtu.be/${YT}`);
  await a.play(`https://drive.google.com/file/d/${LOOSE}/view`);
  await a.play(LINK);
  assert.equal(room.room.movie.startsWith('link:'), true, 'it plays');
  const mine = await library(asha);
  assert.deepEqual(mine.map((m) => [m.type, m.name, m.visibility, m.lists]).sort(), [
    ['driveFile', 'Moon Walk', 'private', []], ['link', 'Clip', 'private', []], ['youtube', 'Moon landing', 'private', []],
  ]);
  assert.deepEqual(await library(ben), []);
  assert.deepEqual(await library(admin), []);
  assert.deepEqual((await get('/api/libraries', ben)).shared, []);
  // Nothing sent to the others names the item, or the Library it went to.
  const ids = mine.flatMap((m) => [m.mediaId, m.share]);
  for (const id of ids) assert.equal(JSON.stringify([a.sent, b.sent]).includes(id), false);
});

test('the same link again is the same item, and keeps its name', skip, async () => {
  const { people: [a, b] } = await roomWith('asha', 'ben');
  await a.play(LINK, { title: 'Our clip' });
  await a.play(LINK);
  await a.play(`https://www.youtube.com/watch?v=${YT}`);
  await a.play(`https://youtu.be/${YT}`);
  assert.deepEqual(await names(asha), ['Moon landing', 'Our clip']);
  // Someone else who plays it has their own.
  await b.play(LINK);
  assert.deepEqual(await names(ben), ['Clip']);
  // Adding it to a playlist by link uses the item too.
  const res = await (await call('/api/libraries', asha, { name: 'Clips', add: { link: LINK } })).json();
  assert.equal(res.media.length, 2);
  assert.deepEqual(res.libraries[0].items.map((i) => i.name), ['Our clip']);
});

test('a video watched for the first time goes in the watcher’s Library, unless a Drive folder of theirs has it', skip, async () => {
  db.exec(`INSERT INTO media (id, owner_id, kind, ref, title, created_at) VALUES ('f1', 2, 'drive_folder', '${FOLDER}', 'Films', 0);
    INSERT INTO libraries (id, name, owner_id, created_at) VALUES ('films', 'Films', 2, 0);
    INSERT INTO library_items (library_id, media_id, position, added_at) VALUES ('films', 'f1', 0, 0);
    INSERT INTO drive_folders (id, name, files, listed_at) VALUES ('${FOLDER}', 'Films', '[{"id":"${IN_FOLDER}","name":"a.mp4","rel":"a.mp4"}]', ${Date.now()})`);
  const watch = (as, movie, title) => call('/api/progress', as, { movie, title, pos: 60 });
  await watch(asha, `drive:${IN_FOLDER}`, 'In the folder');
  await watch(asha, `drive:${LOOSE}`, 'Loose one');
  await watch(asha, `yt:${YT}`, 'Moon landing');
  assert.deepEqual(await names(asha), ['Loose one', 'Moon landing']);
  await watch(ben, `drive:${IN_FOLDER}`, 'In the folder');
  assert.deepEqual(await names(ben), ['In the folder'], 'the folder isn’t his');
  // Not things that can't be played again, nor made-up keys.
  for (const key of ['link:ab12cd34', 'yt:short', 'drive:nope', 'yt:"/><scrip', `drive:${'a"'.repeat(14)}`]) await watch(ben, key, 'x');
  assert.deepEqual(await names(ben), ['In the folder']);
  // Watching on doesn't add it again once it's removed from the Library elsewhere.
  assert.equal((await recent(asha)).length, 3);
});

test('removing an item takes it out of the Library, its playlists and Continue watching, for that person only', skip, async () => {
  for (const as of [asha, ben]) await call('/api/progress', as, { movie: `yt:${YT}`, title: 'Moon landing', pos: 60 });
  const [item] = await library(asha);
  await call('/api/libraries', asha, { name: 'Space', media: [item.mediaId] });
  assert.equal((await call(`/api/media/${item.mediaId}/delete`, ben, {})).status, 404);
  const after = await (await call(`/api/media/${item.mediaId}/delete`, asha, {})).json();
  assert.deepEqual(after.media, []);
  assert.deepEqual(after.libraries[0].items, []);
  assert.deepEqual(await recent(asha), []);
  assert.deepEqual(await names(ben), ['Moon landing']);
  assert.deepEqual(await recent(ben), [`yt:${YT}`]);
});

test('taking a video off Continue watching leaves the item, and everyone else’s place', skip, async () => {
  for (const as of [asha, ben]) await call('/api/progress', as, { movie: `yt:${YT}`, title: 'Moon landing', pos: 60, duration: 600 });
  assert.equal((await call('/api/progress/forget', '', { movie: `yt:${YT}` })).status, 401);
  assert.equal((await call('/api/progress/forget', asha, {})).status, 400);
  assert.equal((await call('/api/progress/forget', asha, { movie: `yt:${YT}` })).status, 200);
  assert.deepEqual(await recent(asha), []);
  assert.deepEqual(await names(asha), ['Moon landing']);
  assert.deepEqual(await recent(ben), [`yt:${YT}`]);
  // Undo puts it back where it was, and never after a newer place.
  await call('/api/progress', asha, { movie: `drive:${LOOSE}`, title: 'Later', pos: 9 });
  await call('/api/progress', asha, { movie: `yt:${YT}`, title: 'Moon landing', pos: 60, at: 1000 });
  assert.deepEqual(await recent(asha), [`drive:${LOOSE}`, `yt:${YT}`]);
  await call('/api/progress', asha, { movie: `drive:${LOOSE}`, title: 'Later', pos: 1, at: 1000 });
  assert.equal((await get('/api/movies', asha)).recent[0].pos, 9);
});

test('a playlist can be made from items picked in the Library, only one’s own', skip, async () => {
  await call('/api/media', asha, { link: LINK });
  await call('/api/media', asha, { link: 'https://cdn.example/Two.mp4' });
  await call('/api/media', ben, { link: 'https://cdn.example/Bens.mp4' });
  const mine = await library(asha);
  const [bens] = await library(ben);
  assert.equal((await call('/api/libraries', asha, { name: 'Mix', media: [mine[0].mediaId, bens.mediaId] })).status, 404);
  assert.deepEqual((await get('/api/libraries', asha)).libraries, [], 'nothing half made');
  const res = await call('/api/libraries', asha, { name: 'Mix', media: mine.map((m) => m.mediaId) });
  assert.equal(res.status, 201);
  const [list] = (await res.json()).libraries;
  assert.deepEqual(list.items.map((i) => i.mediaId), mine.map((m) => m.mediaId), 'in the order picked');
  assert.equal(list.visibility, 'private');
  // Someone else's playlist, once public, shows in it which of my items it has only to me.
  await call(`/api/libraries/${list.id}`, asha, { visibility: 'public' });
  assert.deepEqual((await get('/api/libraries', ben)).media.map((m) => m.name), ['Bens']);
});

test('migration 0007 adds what people had watched to their Library, and changes nothing else', skip, () => {
  const old = new sqlite.DatabaseSync(':memory:');
  migrate(old, (f) => f < '0007');
  old.exec(`${USERS};
    INSERT INTO media (id, owner_id, kind, ref, title, created_at, visibility) VALUES
      ('m1', 2, 'youtube', '${YT}', 'My name for it', 5, 'public'), ('m2', 2, 'drive_folder', '${FOLDER}', 'Films', 6, 'private');
    INSERT INTO drive_folders (id, name, files, listed_at) VALUES ('${FOLDER}', 'Films', '[{"id":"${IN_FOLDER}"}]', 0);
    INSERT INTO libraries (id, name, owner_id, created_at) VALUES ('l1', 'Mix', 2, 0);
    INSERT INTO library_items (library_id, media_id, position, added_at) VALUES ('l1', 'm2', 0, 0);
    INSERT INTO watch_progress (user_id, media_key, title, position, duration, updated_at) VALUES
      (2, 'yt:${YT}', 'Moon landing', 60, 600, 10), (2, 'drive:${IN_FOLDER}', 'In the folder', 60, 600, 11), (2, 'drive:${LOOSE}', 'Loose one', 60, 600, 12),
      (3, 'yt:${YT}', 'Moon landing', 60, 600, 13), (3, 'drive:${IN_FOLDER}', 'In the folder', 60, 600, 14),
      (3, 'link:ab12cd34', 'A link', 60, 600, 15), (3, 'yt:bad"id-here', 'Odd', 60, 600, 16), (3, 'Films/a.mp4', 'A file', 60, 600, 17)`);
  const rows = (sql) => old.prepare(sql).all().map((r) => ({ ...r }));
  const tables = ['users', 'libraries', 'library_items', 'drive_folders', 'watch_progress', 'rooms', 'opened'];
  const before = JSON.stringify([tables.map((t) => rows(`SELECT * FROM ${t}`)), rows("SELECT * FROM media WHERE id IN ('m1', 'm2')")]);
  migrate(old, (f) => f >= '0007' && f < '0008');
  assert.equal(JSON.stringify([tables.map((t) => rows(`SELECT * FROM ${t}`)), rows("SELECT * FROM media WHERE id IN ('m1', 'm2')")]), before);
  const added = rows("SELECT * FROM media WHERE id NOT IN ('m1', 'm2') ORDER BY created_at");
  assert.deepEqual(added.map((m) => [m.owner_id, m.kind, m.ref, m.title, m.visibility, m.created_at]), [
    [2, 'drive_file', LOOSE, 'Loose one', 'private', 12],
    [3, 'youtube', YT, 'Moon landing', 'private', 13],
    [3, 'drive_file', IN_FOLDER, 'In the folder', 'private', 14],
  ]);
  assert.ok(added.every((m) => /^[a-f0-9]{16}$/.test(m.id) && /^[a-f0-9]{24}$/.test(m.share_key)));
});
