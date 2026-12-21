// The hosted Sang's libraries (worker/src/libraries.js) through the Worker's
// own fetch handler, with Node's SQLite standing in for D1 (the real
// migrations) and a stand-in for the Drive API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// node:sqlite stands in for D1; it came in Node 22, so older Nodes skip this.
const sqlite = await import('node:sqlite').catch(() => null);

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const worker = (await import('../worker/src/index.js')).default;

// D1's prepare().bind().first()/all()/run(), and batch().
function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

const FOLDER = 'F'.repeat(28);
const FILM = 'film'.padEnd(28, '0');
const drive = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (u.pathname === `/files/${FOLDER}`) return send(200, { name: 'Our films', mimeType: 'application/vnd.google-apps.folder' });
  if (u.pathname === '/files' && u.searchParams.get('q').includes(FOLDER)) {
    return send(200, { files: [{ id: FILM, name: 'Moon Walk (2001).mp4', mimeType: 'video/mp4', size: '10' }] });
  }
  return send(404, { error: { code: 404 } });
});

let env, cookie = '', otherCookie = '';
const rooms = [];
before(async () => {
  if (!sqlite) return;
  await new Promise((r) => drive.listen(0, '127.0.0.1', r));
  const db = new sqlite.DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(root, 'worker', 'migrations')).sort()) db.exec(fs.readFileSync(path.join(root, 'worker', 'migrations', f), 'utf8'));
  env = {
    DB: d1(db),
    ROOMS: { idFromName: (n) => n, get: () => ({ fetch: async (r) => { rooms.push(new URL(r.url).pathname); return new URL(r.url).pathname === '/info' ? Response.json({}) : new Response('ok'); } }) },
    SANG_SETUP_CODE: 'setup', SANG_SIGNUPS: 'open', SANG_PUBLIC_URL: 'https://sang.example',
    SANG_DRIVE_KEY: 'k', SANG_DRIVE_API: `http://127.0.0.1:${drive.address().port}`,
  };
  const signup = async (username, code) => {
    const res = await call('/api/auth/signup', { username, password: 'a long password', code });
    return res.headers.get('set-cookie').split(';')[0];
  };
  cookie = await signup('admin', 'setup');
  otherCookie = await signup('friend');
});
after(() => sqlite && drive.close());

function call(p, body, as = cookie) {
  const init = body === undefined ? { headers: { cookie: as } } : { method: 'POST', headers: { cookie: as, 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  return worker.fetch(new Request(`https://sang.example${p}`, init), env, { waitUntil: () => {} });
}
const get = async (p, as) => (await call(p, undefined, as)).json();

test('hosted libraries: Drive folders, each room its own', { skip: !sqlite && 'needs node:sqlite (Node 22+)' }, async () => {
  assert.equal((await call('/api/libraries', undefined, '')).status, 401, 'signed in only');
  let res = await call('/api/libraries', { name: 'Ours', sources: [{ path: '/films' }] });
  assert.equal(res.status, 400, 'no PC folders here');
  res = await call('/api/libraries', { name: 'Ours', sources: [{ drive: `https://drive.google.com/drive/folders/${FOLDER}` }] });
  assert.equal(res.status, 201);
  const lib = (await res.json()).libraries[0];
  assert.deepEqual([lib.id, lib.name, lib.mine, lib.sources[0].name, lib.sources[0].count], ['ours', 'Ours', true, 'Our films', 1]);

  // Someone else sees it but can't change it.
  assert.equal((await get('/api/libraries', otherCookie)).libraries[0].mine, false);
  assert.equal((await call(`/api/libraries/${lib.id}`, { name: 'Mine now' }, otherCookie)).status, 403);

  // A room that uses it: signed-in users see its films; signed-out requests get 401 (account-only).
  res = await call('/api/rooms', { name: 'Film club', libraries: [lib.id, 'nope'] });
  const room = await res.json();
  assert.deepEqual((await get(`/api/rooms/${room.id}`)).libraries, [lib.id]);
  assert.equal((await call(`/api/movies?room=${room.id}`, undefined, '')).status, 401, 'account-only');
  const data = await get(`/api/movies?room=${room.id}`, otherCookie);
  assert.deepEqual(data.roomLibraries, [lib.id]);
  assert.equal(data.canManage, false, 'non-owner doesn’t choose the room’s libraries');
  assert.deepEqual(data.movies.map((m) => [m.path, m.name, m.playable, m.in[0].rel]), [[`drive:${FILM}`, 'Moon Walk (2001)', true, 'Moon Walk (2001).mp4']]);

  // Hide a film; only its maker (or the admin) chooses the room's libraries.
  await call(`/api/libraries/${lib.id}`, { hide: `drive:${FILM}` });
  assert.equal((await get(`/api/movies?room=${room.id}`)).movies[0].in[0].hidden, true);
  assert.equal((await call(`/api/rooms/${room.id}/libraries`, { libraries: null }, otherCookie)).status, 403);
  assert.equal((await call(`/api/rooms/${room.id}/libraries`, { libraries: null })).status, 200);
  assert.ok(rooms.includes('/library'), 'the room hears of it');
  assert.equal((await get(`/api/rooms/${room.id}`)).libraries, null);

  // Deleting a library takes it out of the rooms.
  await call(`/api/rooms/${room.id}/libraries`, { libraries: [lib.id] });
  assert.equal((await call(`/api/libraries/${lib.id}/delete`, {})).status, 200);
  assert.equal((await get(`/api/rooms/${room.id}`)).libraries, null);
  assert.deepEqual((await get(`/api/movies?room=${room.id}`)).movies, []);
});
