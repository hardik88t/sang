// Flat and imported playlists on the hosted Sang: someone's own playlist holds
// only videos, and one made from a Drive folder or a YouTube playlist shows what
// its source holds and can't be changed here. Google and YouTube are stand-ins.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listYouTubePlaylist, parseMediaLink, parseYouTubePlaylist, YouTubeError } from '../sources.js';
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
    run: async () => { ran += 1; db.prepare(sql).run(...args); return { success: true }; },
  });
  return { prepare: (sql) => stmt(sql) };
}
let ran = 0;
const dir = path.join(root, 'worker', 'migrations');
const migrate = (db, pick = () => true) => {
  for (const f of fs.readdirSync(dir).sort().filter(pick)) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
};
const USERS = `INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES
  (1, 'boss', 'h', 's', 1, 'admin', 0), (2, 'asha', 'h', 's', 1, 'user', 0), (3, 'ben', 'h', 's', 1, 'user', 0)`;

const FOLDER = 'F'.repeat(28);
const LIST = 'PLmoonwalks0001';
const vid = (n) => `video${String(n).padStart(6, '0')}`;
const file = (n) => `ep${n}x`.padEnd(28, '0');
const folderLink = `https://drive.google.com/drive/folders/${FOLDER}`;
const listLink = `https://www.youtube.com/playlist?list=${LIST}`;

// What Google answers: `yt` is 'ok', or the error the YouTube Data API gives.
let yt, size, feedSize, listUp, files, asked;
const fault = (status, reason, message = reason) => [status, { error: { code: status, message, errors: [{ reason }], details: [{ reason }] } }];
const google = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const q = u.searchParams;
  asked.push(u.pathname);
  const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  if (u.pathname === `/drive/files/${FOLDER}`) return send(200, { name: 'Our show', mimeType: 'application/vnd.google-apps.folder' });
  if (u.pathname === '/drive/files') return send(200, { files: files.map((n) => ({ id: file(n), name: `Show S01E${String(n).padStart(2, '0')}.mp4`, mimeType: 'video/mp4', size: '10' })) });
  const known = listUp && [q.get('id'), q.get('playlistId'), q.get('playlist_id')].includes(LIST);
  if (u.pathname.startsWith('/yt/v3/')) {
    if (yt === 'off') return send(...fault(403, 'accessNotConfigured'));
    if (yt === 'blocked') return send(...fault(403, 'API_KEY_SERVICE_BLOCKED'));
    if (yt === 'limit') return send(...fault(403, 'quotaExceeded'));
    if (u.pathname.endsWith('/playlists')) return send(200, { items: known ? [{ snippet: { title: 'Moon walks' } }] : [] });
    const from = Number(q.get('pageToken') || 0);
    const items = Array.from({ length: size }, (_, n) => ({ snippet: { title: `Walk ${n}`, resourceId: { videoId: vid(n) } }, status: { privacyStatus: 'public' } }));
    items.push({ snippet: { title: 'Private video', resourceId: { videoId: 'privatevid1' } }, status: { privacyStatus: 'private' } });
    return send(200, { items: items.slice(from, from + 50), ...(from + 50 < items.length ? { nextPageToken: String(from + 50) } : {}) });
  }
  if (u.pathname === '/yt/feed') {
    if (!known) return send(404, 'no', 'text/html');
    const entries = Array.from({ length: feedSize }, (_, n) => `<entry><id>yt:video:${vid(n)}</id><yt:videoId>${vid(n)}</yt:videoId><title>Walk ${n} &amp; back &#39;home&#39;</title></entry>`);
    return send(200, `<?xml version="1.0"?><feed><title>Moon walks</title>${entries.join('')}</feed>`, 'text/xml');
  }
  return send(404, { error: { code: 404 } });
});
let at;
before(async () => { await new Promise((r) => google.listen(0, '127.0.0.1', r)); at = `http://127.0.0.1:${google.address().port}`; });
after(() => google.close());

let env, db, admin, asha, ben;
beforeEach(async () => {
  [yt, size, feedSize, listUp, files, asked] = ['ok', 3, 15, true, [2, 10, 1], []];
  if (!sqlite) return;
  db = new sqlite.DatabaseSync(':memory:');
  migrate(db);
  db.exec(USERS);
  await use(db);
});
async function use(which) {
  env = {
    DB: d1(which), SANG_PUBLIC_URL: 'https://sang.example', SANG_DRIVE_KEY: 'k', SANG_DRIVE_API: `${at}/drive`, SANG_YOUTUBE_API: `${at}/yt`,
    ROOMS: { idFromName: (n) => n, get: () => ({ fetch: async () => Response.json({ ok: true }) }) },
  };
  [admin, asha, ben] = await Promise.all([1, 2, 3].map(async (id) => `sang_session=${await startSession(env, id)}`));
}
const call = (p, as, body) => worker.fetch(new Request(`https://sang.example${p}`, body === undefined
  ? { headers: { cookie: as } }
  : { method: 'POST', headers: { cookie: as, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, { waitUntil: () => {} });
const get = async (p, as) => (await call(p, as)).json();
const status = async (...a) => (await call(...a)).status;
const make = async (as, body) => { const d = await (await call('/api/libraries', as, body)).json(); return d.libraries?.find((l) => l.id === d.made) || d; };
const titles = (l) => l.items.map((i) => i.name);
const filmsOf = async (as, q = '') => (await get(`/api/movies${q}`, as)).movies.map((m) => m.path);

const list = (over = {}) => listYouTubePlaylist(LIST, 'key', 'https://sang.example/', { api: `${at}/yt/v3`, feed: `${at}/yt/feed`, ...over });

test('YouTube playlist links, alone and on a video’s link', () => {
  assert.deepEqual(parseYouTubePlaylist(listLink), { id: LIST, only: true });
  assert.deepEqual(parseYouTubePlaylist(`https://m.youtube.com/watch?v=${vid(1)}&list=${LIST}&index=2`), { id: LIST, only: false });
  assert.deepEqual(parseYouTubePlaylist(`https://youtu.be/${vid(1)}?list=${LIST}`), { id: LIST, only: false });
  for (const text of [`https://youtu.be/${vid(1)}`, `https://example.com/playlist?list=${LIST}`, 'https://www.youtube.com/playlist?list=a"b', 'nothing']) assert.equal(parseYouTubePlaylist(text), null, text);
  assert.deepEqual(parseMediaLink(listLink), { kind: 'youtube_playlist', ref: LIST });
  assert.deepEqual(parseMediaLink(`https://www.youtube.com/watch?v=${vid(1)}&list=${LIST}`), { kind: 'youtube', ref: vid(1) }, 'a video’s link is the video');
});

test('a YouTube playlist is read whole with a key, in order, without the videos nobody can play', async () => {
  size = 120;
  const got = await list();
  assert.deepEqual([got.name, got.videos.length, got.partial], ['Moon walks', 120, null]);
  assert.deepEqual([got.videos[0], got.videos[119].id], [{ id: vid(0), title: 'Walk 0' }, vid(119)]);
  assert.equal((await list({ maxVideos: 70 })).videos.length, 70);
});

test('without the API it reads YouTube’s feed, and says why only 15 are there', async () => {
  for (const why of ['off', 'blocked', 'limit']) {
    yt = why;
    const got = await list();
    assert.deepEqual([got.name, got.videos.length, got.partial], ['Moon walks', 15, why]);
    assert.equal(got.videos[1].title, 'Walk 1 & back \'home\'');
  }
  assert.equal((await listYouTubePlaylist(LIST, '', '', { api: `${at}/yt/v3`, feed: `${at}/yt/feed` })).partial, 'nokey');
  feedSize = 4;
  assert.equal((await list()).partial, null, 'a short playlist is all there');
});

test('playlists YouTube doesn’t open to others say so', async () => {
  for (const id of ['WL', 'LL', 'RDvideo000001']) await assert.rejects(listYouTubePlaylist(id, 'key', '', {}), YouTubeError);
  assert.deepEqual(asked, [], 'without asking');
  listUp = false;
  await assert.rejects(list(), /private/);
  yt = 'off';
  await assert.rejects(list(), /private/);
});

test('a folder or a YouTube playlist becomes a playlist that shows what its source holds', skip, async () => {
  const show = await make(asha, { add: { link: folderLink } });
  assert.deepEqual([show.name, show.visibility, show.items.map((i) => [i.type, i.count])], ['Our show', 'private', [['drive', 3]]]);
  // Added from the Library, without naming a playlist, it's the same.
  const res = await call('/api/media', asha, { link: listLink });
  assert.equal(res.status, 201);
  const data = await res.json();
  const walks = data.libraries.find((l) => l.id === data.made);
  assert.deepEqual([walks.name, walks.items.map((i) => [i.type, i.count, i.partial, i.url])], ['Moon walks', [['ytPlaylist', 3, undefined, listLink]]]);
  assert.deepEqual(data.media, [], 'a source isn’t a video');
  const { movies } = await get(`/api/movies?library=${walks.id}`, asha);
  assert.deepEqual(movies.map((m) => [m.path, m.name, m.in[0].n, m.in[0].colName]), [0, 1, 2].map((n) => [`yt:${vid(n)}`, `Walk ${n}`, n, 'Moon walks']));

  assert.equal(await status('/api/media', asha, { link: listLink }), 400, 'once is enough');

  // It follows the source.
  size = 5;
  await call(`/api/libraries/${walks.id}/refresh`, asha, {});
  assert.equal((await filmsOf(asha, `?library=${walks.id}`)).length, 5);
  // With the day's limit used up, the whole list stays rather than 15 of it.
  yt = 'limit';
  await call(`/api/libraries/${walks.id}/refresh`, asha, {});
  assert.deepEqual((await get('/api/libraries', asha)).libraries.find((l) => l.id === walks.id).items.map((i) => [i.count, i.partial]), [[5, undefined]]);
});

test('an imported playlist refuses to be added to, moved or taken from; it can be renamed, shared and deleted', skip, async () => {
  const lone = (await (await call('/api/media', asha, { link: 'https://cdn.example/Trailer.mp4' })).json()).media[0];
  for (const link of [folderLink, listLink]) {
    const l = await make(asha, { add: { link } });
    const inside = l.items[0].mediaId;
    for (const change of [{ add: { media: lone.mediaId } }, { add: { link: 'https://cdn.example/B.mp4' } }, { videos: [{ media: lone.mediaId }] }, { sources: [] }, { remove: inside }, { move: { media: inside, to: 0 } }]) {
      const res = await call(`/api/libraries/${l.id}`, asha, change);
      assert.equal(res.status, 400, JSON.stringify(change));
      assert.match((await res.json()).error, /shows what’s in/);
    }
    assert.equal(await status(`/api/media/${inside}/delete`, asha, {}), 400, 'nor by removing its source');
    assert.equal(await status(`/api/libraries/${l.id}`, asha, { name: 'Other name', visibility: 'public' }), 200);
    const seen = (await get('/api/libraries', ben)).libraries.find((x) => x.id === l.id);
    assert.deepEqual([seen.name, seen.mine, seen.items.length], ['Other name', false, 1]);
    assert.equal(await status(`/api/libraries/${l.id}/delete`, ben, {}), 403);
    assert.equal(await status(`/api/libraries/${l.id}/delete`, asha, {}), 200);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM media WHERE kind IN ('drive_folder', 'youtube_playlist')").get().n, 0, 'nothing of it is left behind');
  assert.deepEqual((await get('/api/libraries', asha)).media.map((m) => m.name), ['Trailer']);
});

test('someone’s own playlist holds videos only, from anywhere', skip, async () => {
  const own = await make(asha, { name: 'Mix', videos: [{ link: 'https://cdn.example/A.mp4', title: 'A' }, { link: `https://youtu.be/${vid(1)}`, title: 'One' }, { link: `https://drive.google.com/file/d/${file(1)}/view`, title: 'Ep' }] });
  assert.deepEqual(titles(own), ['A', 'One', 'Ep']);
  assert.deepEqual(asked, [], 'videos that were already open here aren’t looked up again');
  for (const link of [folderLink, listLink]) {
    assert.equal(await status(`/api/libraries/${own.id}`, asha, { add: { link } }), 400);
    assert.equal(await status(`/api/libraries/${own.id}`, asha, { videos: [{ link, title: 'x' }] }), 400);
    assert.equal(await status('/api/libraries', asha, { name: 'Both', add: { link }, videos: [{ link: 'https://cdn.example/A.mp4', title: 'A' }] }), 400);
  }
  assert.equal((await get('/api/libraries', asha)).libraries.length, 1, 'nothing half made');
  assert.equal(await status('/api/libraries', asha, { videos: [{ link: 'https://cdn.example/A.mp4', title: 'A' }] }), 400, 'your own needs a name');
  // In the order asked, mixing what's in the Library and what isn't.
  const { media } = await get('/api/libraries', asha);
  const one = media.find((m) => m.name === 'One');
  const again = await make(asha, { name: 'Order', videos: [{ link: 'https://cdn.example/Z.mp4', title: 'Z' }, { media: one.mediaId }, { link: 'https://cdn.example/A.mp4', title: 'Another name' }] });
  assert.deepEqual(titles(again), ['Z', 'One', 'A'], 'and each is the item they already had');
  assert.equal(await status(`/api/libraries/${again.id}`, asha, { move: { media: again.items[2].mediaId, to: 0 } }), 200);
  assert.deepEqual(titles((await get('/api/libraries', asha)).libraries.find((l) => l.id === again.id)), ['A', 'Z', 'One']);
});

test('adding a playlist to another copies its videos, once each and up to the limit', skip, async () => {
  const show = await make(asha, { add: { link: folderLink } });
  const own = await make(asha, { name: 'Mix', videos: [{ link: `https://drive.google.com/file/d/${file(2)}/view`, title: 'Second' }] });
  let res = await (await call(`/api/libraries/${own.id}`, asha, { add: { playlist: show.id } })).json();
  assert.deepEqual([res.added, res.left], [2, 0], 'the one it had is skipped');
  assert.deepEqual(titles(res.libraries.find((l) => l.id === own.id)), ['Second', 'Show S01E01', 'Show S01E10']);
  assert.equal(res.media.length, 3, 'copied videos are in the Library');
  assert.equal(await status(`/api/libraries/${own.id}`, asha, { add: { playlist: show.id } }), 400, 'nothing new');
  // The copy is theirs: it stays when the source changes, or the import goes.
  files = [1];
  await call(`/api/libraries/${show.id}/refresh`, asha, {});
  await call(`/api/libraries/${show.id}/delete`, asha, {});
  assert.equal((await get('/api/libraries', asha)).libraries[0].items.length, 3);

  size = 620;
  const walks = await make(asha, { add: { link: listLink } });
  ran = 0;
  res = await (await call(`/api/libraries/${own.id}`, asha, { add: { playlist: walks.id } })).json();
  assert.deepEqual([res.added, res.left], [497, 123]);
  assert.ok(ran < 10, `${ran} writes, however many videos`);
  assert.equal(await status(`/api/libraries/${own.id}`, asha, { add: { link: 'https://cdn.example/More.mp4' } }), 400, 'it’s full');
  const copy = await make(asha, { name: 'All of it', add: { playlist: walks.id } });
  assert.equal(copy.items.length, 500);
});

test('nobody copies or opens a playlist they can’t see, not even the admin', skip, async () => {
  const walks = await make(asha, { add: { link: listLink } });
  assert.deepEqual(await filmsOf(ben), []);
  for (const as of [ben, admin]) {
    const mine = await make(as, { name: 'Mine' });
    assert.equal(await status(`/api/libraries/${mine.id}`, as, { add: { playlist: walks.id } }), 404);
    assert.equal(await status('/api/libraries', as, { name: 'Copy', add: { playlist: walks.id } }), 404);
    assert.equal(await status(`/api/libraries/${walks.id}/refresh`, as, {}), 404);
    assert.deepEqual(await filmsOf(as), []);
    // Nor by the source's own id among their items.
    assert.equal(await status(`/api/libraries/${mine.id}`, as, { add: { media: walks.items[0].mediaId } }), 404);
  }
  // Opened by its link it can be copied; the copy is Ben's own and private.
  await call(`/api/libraries/${walks.id}`, asha, { visibility: 'unlisted' });
  assert.equal(await status('/api/libraries', ben, { name: 'Copy', add: { playlist: walks.id } }), 404, 'not before he has its link');
  await call('/api/open', ben, { key: walks.share });
  const copy = await make(ben, { name: 'Copy', add: { playlist: walks.id } });
  assert.deepEqual([copy.items.length, copy.visibility], [3, 'private']);
  assert.deepEqual((await get('/api/libraries', asha)).media, []);
  assert.deepEqual((await get('/api/libraries', admin)).libraries.map((l) => l.name), ['Mine']);
});

test('a playlist that’s gone private on YouTube doesn’t open for a new person from our copy', skip, async () => {
  await make(asha, { add: { link: listLink } });
  listUp = false;
  assert.equal(await status('/api/libraries', ben, { add: { link: listLink } }), 400);
  assert.equal((await filmsOf(asha)).length, 3, 'whoever had it keeps the list');
});

test('a video watched from an imported playlist isn’t added to the Library again', skip, async () => {
  await make(asha, { add: { link: listLink } });
  for (const as of [asha, ben]) await call('/api/progress', as, { movie: `yt:${vid(1)}`, title: 'Walk 1', pos: 60 });
  assert.deepEqual((await get('/api/libraries', asha)).media, []);
  assert.deepEqual((await get('/api/libraries', ben)).media.map((m) => m.name), ['Walk 1']);
});

test('migration 0009: folders outside a playlist become playlists for the same people, and nothing else changes', skip, async () => {
  const old = new sqlite.DatabaseSync(':memory:');
  migrate(old, (f) => f < '0009');
  const G = 'G'.repeat(28);
  const key = (c) => c.repeat(24);
  const names = JSON.stringify([2, 1].map((n) => ({ id: file(n), name: `Show S01E0${n}.mp4`, rel: `Show S01E0${n}.mp4`, size: 1 })));
  old.exec(`${USERS};
    INSERT INTO media (id, owner_id, kind, ref, title, created_at, visibility, share_key) VALUES
      ('loose', 2, 'drive_folder', '${FOLDER}', 'Family films', 5, 'unlisted', '${key('a')}'), ('secret', 2, 'drive_folder', '${G}', 'Secret films', 6, 'private', '${key('b')}'),
      ('one', 3, 'drive_folder', '${FOLDER}', 'Our show', 7, 'private', '${key('c')}'), ('in', 3, 'drive_folder', '${G}', 'More', 8, 'private', '${key('d')}'),
      ('v1', 3, 'youtube', '${vid(1)}', 'One', 9, 'private', '${key('e')}'), ('v2', 2, 'youtube', '${vid(2)}', 'Two', 9, 'public', '${key('f')}');
    INSERT INTO drive_folders (id, name, files, listed_at) VALUES ('${FOLDER}', 'Our show', '${names}', ${Date.now()}), ('${G}', 'More', '[]', ${Date.now()});
    INSERT INTO libraries (id, name, owner_id, created_at, visibility, share_key) VALUES ('show', 'Show', 3, 0, 'private', '${key('1')}'), ('mixed', 'Mixed', 3, 1, 'private', '${key('2')}');
    INSERT INTO library_items (library_id, media_id, position, added_at) VALUES ('show', 'one', 0, 0), ('mixed', 'v1', 0, 0), ('mixed', 'one', 1, 0), ('mixed', 'in', 2, 0);
    INSERT INTO opened (user_id, kind, item_id, opened_at) VALUES (3, 'media', 'loose', 1), (3, 'media', 'v2', 1), (1, 'room', 'r', 1);
    INSERT INTO rooms (id, name, owner_id, created_at, last_used_at, libraries) VALUES ('club-abcdefgh', 'Club', 3, 0, 0, '["show","mixed"]')`);
  const rows = (sql) => old.prepare(sql).all().map((r) => ({ ...r }));
  const kept = () => JSON.stringify([rows("SELECT * FROM libraries WHERE id IN ('show', 'mixed')"), rows("SELECT * FROM library_items WHERE library_id IN ('show', 'mixed')"),
    rows("SELECT * FROM media WHERE id <> 'loose' ORDER BY id").map(({ fails, failed_at, ...m }) => m), rows("SELECT * FROM opened WHERE item_id <> 'loose' AND kind <> 'library'"), ...['rooms', 'drive_folders', 'users'].map((t) => rows(`SELECT * FROM ${t}`).map(({ trusted, rules, ...r }) => r))]);
  const before = kept();
  migrate(old, (f) => f >= '0009');
  assert.equal(kept(), before);
  assert.equal(rows('SELECT COUNT(*) AS n FROM media')[0].n, 6);
  assert.deepEqual(rows("SELECT name, owner_id, visibility, share_key, created_at FROM libraries WHERE id LIKE 'folder-%' ORDER BY created_at"), [
    { name: 'Family films', owner_id: 2, visibility: 'unlisted', share_key: key('a'), created_at: 5 }, { name: 'Secret films', owner_id: 2, visibility: 'private', share_key: key('b'), created_at: 6 },
  ]);
  assert.equal(rows("SELECT name FROM sqlite_master WHERE name = 'moving'").length, 0);

  await use(old);
  // Ben, who had opened the folder's link, still has it; the private one stays Asha's.
  assert.deepEqual((await get('/api/libraries', ben)).libraries.map((l) => l.name), ['Show', 'Mixed', 'Family films']);
  assert.deepEqual((await get('/api/libraries', admin)).libraries, []);
  assert.equal(await status('/api/open', admin, { key: key('b') }), 404);
  const opened = await (await call('/api/open', admin, { key: key('a') })).json();
  assert.deepEqual([opened.kind, opened.name], ['library', 'Family films'], 'the old link opens it');
  assert.deepEqual((await get('/api/rooms/club-abcdefgh', ben)).libraries, ['show', 'mixed']);

  // The one that held a folder alone is an import now; the mixed one still plays all of it, and can be changed.
  assert.equal(await status('/api/libraries/show', ben, { add: { media: 'v1' } }), 400);
  assert.deepEqual((await filmsOf(ben, '?library=mixed')).sort(), [`drive:${file(1)}`, `drive:${file(2)}`, `yt:${vid(1)}`].sort());
  assert.equal(await status('/api/libraries/mixed', ben, { videos: [{ link: 'https://cdn.example/New.mp4', title: 'New' }] }), 200);
  assert.equal(await status('/api/libraries/mixed', ben, { add: { link: listLink } }), 400);
  const flat = await make(ben, { name: 'Flat', add: { playlist: 'mixed' } });
  assert.deepEqual(titles(flat), ['One', 'Show S01E01', 'Show S01E02', 'New']);
});
