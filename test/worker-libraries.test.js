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
  if (u.pathname === `/files/${FILM}`) return send(200, { name: 'Moon Walk (2001).mp4', mimeType: 'video/mp4', size: '10', md5Checksum: 'abc' });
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
  assert.match(lib.id, /^ours-[a-f0-9]{8}$/);
  assert.deepEqual([lib.name, lib.mine, lib.visibility, lib.sources[0].name, lib.sources[0].count], ['Ours', true, 'private', 'Our films', 1]);

  // A public one is seen by someone else, who can't change it.
  await call(`/api/libraries/${lib.id}`, { visibility: 'public' });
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

  // Deleting a library takes it out of the rooms. A room left with none has
  // none: it doesn't go back to showing everything.
  await call(`/api/rooms/${room.id}/libraries`, { libraries: [lib.id] });
  assert.equal((await call(`/api/libraries/${lib.id}/delete`, {})).status, 200);
  assert.deepEqual((await get(`/api/rooms/${room.id}`)).libraries, []);
  assert.deepEqual((await get(`/api/movies?room=${room.id}`)).movies, []);
});

test('hosted media: a playlist mixes items, and every item is in its owner’s Library', { skip: !sqlite && 'needs node:sqlite (Node 22+)' }, async () => {
  // A library with a Drive folder, then a plain video link and a Drive video added to it.
  let res = await call('/api/libraries', { name: 'Mixed', add: { link: `https://drive.google.com/drive/folders/${FOLDER}` } });
  assert.equal(res.status, 201);
  const lib = (await res.json()).libraries.find((l) => l.name === 'Mixed');
  res = await call(`/api/libraries/${lib.id}`, { add: { link: 'https://cdn.example/show/Episode.One.mp4' } });
  assert.equal(res.status, 200);
  assert.equal((await call(`/api/libraries/${lib.id}`, { add: { link: 'https://cdn.example/show/Episode.One.mp4' } })).status, 400, 'no duplicates');
  res = await call(`/api/libraries/${lib.id}`, { add: { link: `https://drive.google.com/file/d/${FILM}/view` } });
  const items = (await res.json()).libraries.find((l) => l.id === lib.id).items;
  assert.deepEqual(items.map((i) => [i.type, i.name]), [['drive', 'Our films'], ['link', 'Episode One'], ['driveFile', 'Moon Walk (2001)']]);
  assert.equal((await call(`/api/libraries/${lib.id}`, { add: { link: 'not a link' } })).status, 400);

  // Films: the folder's videos carry the folder as their collection.
  const films = (await get(`/api/movies?library=${lib.id}`)).movies;
  const inFolder = films.find((m) => m.path === `drive:${FILM}`).in.find((w) => w.col);
  assert.equal(inFolder.colName, 'Our films');
  assert.ok(films.some((m) => m.path === 'url:https://cdn.example/show/Episode.One.mp4' && m.link));

  // The Library: only whoever added it sees it, on Home too. What was added to the playlist is there as well.
  assert.deepEqual((await get('/api/libraries')).media.map((m) => [m.type, m.name, m.lists]).sort(),
    [['drive', 'Our films', [lib.id]], ['driveFile', 'Moon Walk (2001)', [lib.id]], ['link', 'Episode One', [lib.id]]]);
  res = await call('/api/media', { link: 'https://cdn.example/private/Trailer.mp4', title: 'My trailer' });
  assert.equal(res.status, 201);
  const mine = (await res.json()).media.filter((m) => !m.lists.length);
  assert.deepEqual(mine.map((m) => [m.type, m.name]), [['link', 'My trailer']]);
  assert.deepEqual((await get('/api/libraries', otherCookie)).media, []);
  assert.ok((await get('/api/movies')).movies.some((m) => m.in.some((w) => w.lib === '@mine')));
  assert.ok(!(await get('/api/movies', otherCookie)).movies.some((m) => m.in.some((w) => w.lib === '@mine')));
  assert.equal((await call(`/api/media/${mine[0].mediaId}/delete`, {}, otherCookie)).status, 404);

  // Saving it to a playlist keeps it in the Library, and so does taking it out again.
  const trailer = (data) => data.media.find((m) => m.mediaId === mine[0].mediaId);
  res = await call(`/api/libraries/${lib.id}`, { add: { media: mine[0].mediaId } });
  assert.deepEqual(trailer(await res.json()).lists, [lib.id]);
  res = await call(`/api/libraries/${lib.id}`, { remove: mine[0].mediaId });
  let data = await res.json();
  assert.equal(data.libraries.find((l) => l.id === lib.id).items.length, 3);
  assert.deepEqual(trailer(data).lists, []);
  // Deleting the whole playlist leaves its items in the Library too.
  data = await (await call(`/api/libraries/${lib.id}/delete`, {})).json();
  assert.equal(data.libraries.some((l) => l.id === lib.id), false);
  assert.equal(data.media.length, 4);
  assert.ok(data.media.every((m) => !m.lists.length && m.visibility === 'private'));
});

test('migration 0005 turns each library’s Drive folders into media items', { skip: !sqlite && 'needs node:sqlite (Node 22+)' }, () => {
  const db = new sqlite.DatabaseSync(':memory:');
  const files = fs.readdirSync(path.join(root, 'worker', 'migrations')).sort();
  for (const f of files.filter((x) => x < '0005')) db.exec(fs.readFileSync(path.join(root, 'worker', 'migrations', f), 'utf8'));
  db.exec("INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES (1, 'a', 'h', 's', 1, 'admin', 0)");
  db.exec(`INSERT INTO libraries (id, name, owner_id, sources, hidden, created_at) VALUES ('s1', 'Season 1', 1, '[{"drive":"${FOLDER}"}]', '[]', 0)`);
  db.exec(`INSERT INTO drive_folders (id, name, files, listed_at) VALUES ('${FOLDER}', 'Our films', '[]', 0)`);
  for (const f of files.filter((x) => x >= '0005')) db.exec(fs.readFileSync(path.join(root, 'worker', 'migrations', f), 'utf8'));
  const rows = db.prepare('SELECT li.library_id, m.kind, m.ref, m.title, m.owner_id FROM library_items li JOIN media m ON m.id = li.media_id').all();
  assert.deepEqual(rows.map((r) => ({ ...r })), [{ library_id: 's1', kind: 'drive_folder', ref: FOLDER, title: 'Our films', owner_id: 1 }]);
});
