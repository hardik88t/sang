// Libraries: named sets of PC folders and shared Google Drive folders, managed
// from the home page; each room uses some of them. Drive is a stand-in here.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { parseDriveFolder, listDriveFolder, driveMedia } from '../sources.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const films = tmp('wp-lib-');
const extra = tmp('wp-lib-extra-');
fs.writeFileSync(path.join(films, 'Local One.mp4'), 'x');
fs.writeFileSync(path.join(extra, 'Extra One.mp4'), 'x');
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;

// A stand-in for the Drive API: one shared folder with a film, a season
// folder of episodes (one of them MKV) and a note.
const FOLDER = 'F'.repeat(28), SEASON = 'S'.repeat(28);
const file = (id, name, mimeType, extraFields = {}) => ({ id: id.padEnd(28, '0'), name, mimeType, size: '1000', md5Checksum: id, ...extraFields });
const DRIVE = {
  [FOLDER]: { name: 'Shared films', mimeType: 'application/vnd.google-apps.folder', children: [
    file('moon', 'Moon Walk (2001).mp4', 'video/mp4', { videoMediaMetadata: { durationMillis: '600000' } }),
    { id: SEASON, name: 'Season 1', mimeType: 'application/vnd.google-apps.folder' },
    file('note', 'notes.txt', 'text/plain'),
  ] },
  [SEASON]: { name: 'Season 1', mimeType: 'application/vnd.google-apps.folder', children: [
    file('ep1', 'Planet Tour S01E01.mp4', 'video/mp4'),
    file('ep2', 'Planet Tour S01E02.mkv', 'video/x-matroska'),
  ] },
};
const MOON = 'moon'.padEnd(28, '0');
let asked = [];
const drive = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  asked.push({ path: u.pathname, key: u.searchParams.get('key'), referer: req.headers.referer });
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (u.pathname === '/files') {
    const parent = /'([\w-]+)' in parents/.exec(u.searchParams.get('q'))?.[1];
    return DRIVE[parent] ? send(200, { files: DRIVE[parent].children }) : send(404, { error: { code: 404 } });
  }
  const id = u.pathname.slice('/files/'.length);
  const f = DRIVE[id] || Object.values(DRIVE).flatMap((d) => d.children).find((c) => c.id === id);
  return f ? send(200, { name: f.name, mimeType: f.mimeType, size: f.size }) : send(404, { error: { code: 404 } });
});

let proc;
before(async () => {
  await new Promise((r) => drive.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', MOVIES_DIR: films, SANG_DIR: tmp('wp-lib-sang-'), XDG_STATE_HOME: tmp('wp-lib-state-'), SANG_SETTINGS_FILE: path.join(tmp('wp-lib-conf-'), 'settings.json'), SANG_DRIVE_KEY: 'test-key', SANG_DRIVE_API: `http://127.0.0.1:${drive.address().port}` },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
});
after(() => {
  proc.kill();
  drive.close();
  for (const d of [films, extra]) fs.rmSync(d, { recursive: true, force: true });
});

const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const get = async (p) => (await fetch(base + p)).json();
// Through Tailscale from a tailnet device, and through Funnel from the internet.
const TAILNET = { 'X-Forwarded-For': '100.64.0.2', 'Tailscale-User-Login': 'someone@example.com' };
const INTERNET = { 'X-Forwarded-For': '203.0.113.9' };

async function client(room) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}`);
  const msgs = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'hello', name: 'Tester' }));
  return {
    send: (m) => ws.send(JSON.stringify(m)),
    next: (pred, ms = 3000) => new Promise((resolve, reject) => {
      const found = msgs.find(pred);
      if (found) { msgs.splice(msgs.indexOf(found), 1); return resolve(found); }
      const t = setTimeout(() => reject(new Error('timed out waiting for message')), ms);
      waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    }),
    clear: () => msgs.splice(0),
    close: () => ws.close(),
  };
}

test('Drive folder links of every shape', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  for (const link of [
    `https://drive.google.com/drive/folders/${id}`,
    `https://drive.google.com/drive/folders/${id}?usp=sharing`,
    `https://drive.google.com/drive/u/0/folders/${id}?usp=drive_link`,
    `https://drive.google.com/embeddedfolderview?id=${id}#grid`,
    `Our films: https://drive.google.com/drive/folders/${id} enjoy`,
  ]) assert.deepEqual(parseDriveFolder(link), { id }, link);
  for (const text of [`https://drive.google.com/file/d/${id}/view`, 'https://example.com/drive/folders/' + id, 'https://drive.google.com/drive/folders/short', 'nothing']) {
    assert.equal(parseDriveFolder(text), null, text);
  }
});

test('a Drive folder lists its videos, three folders deep, with the key and referer', async () => {
  asked = [];
  const got = await listDriveFolder(FOLDER, 'k', 'https://sang.example/', { api: `http://127.0.0.1:${drive.address().port}` });
  assert.equal(got.name, 'Shared films');
  assert.deepEqual(got.files.map((f) => f.rel), ['Moon Walk (2001).mp4', 'Season 1/Planet Tour S01E01.mp4', 'Season 1/Planet Tour S01E02.mkv']);
  assert.equal(got.files[0].duration, 600);
  assert.ok(asked.every((a) => a.key === 'k' && a.referer === 'https://sang.example/'));
  await assert.rejects(listDriveFolder('X'.repeat(28), 'k', 'r', { api: `http://127.0.0.1:${drive.address().port}` }), /doesn’t exist or isn’t shared/);
  await assert.rejects(listDriveFolder(MOON, 'k', 'r', { api: `http://127.0.0.1:${drive.address().port}` }), /a file, not a folder/);
});

test('the first start makes a library of the movies folder', async () => {
  const lib = await get('/api/libraries');
  assert.equal(lib.canManage, true);
  assert.equal(lib.onPC, true);
  assert.deepEqual(lib.libraries.map((l) => [l.name, l.sources.map((s) => s.type)]), [['Films', ['folder']]]);
  const { movies } = await get('/api/movies');
  assert.deepEqual(movies.map((m) => [m.path, m.in.map((w) => w.rel)]), [['Local One.mp4', ['Local One.mp4']]]);
});

test('libraries: make, add a Drive folder, rename, hide, delete', async () => {
  // A wrong link, and a folder that isn't shared, say so.
  let res = await post('/api/libraries', { name: 'Shared', sources: [{ drive: 'https://example.com/nope' }] });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /isn’t a Google Drive folder link/);
  res = await post('/api/libraries', { name: 'Shared', sources: [{ drive: `https://drive.google.com/drive/folders/${'X'.repeat(28)}` }] });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /isn’t shared/);

  res = await post('/api/libraries', { name: 'Shared', sources: [{ drive: `https://drive.google.com/drive/folders/${FOLDER}?usp=sharing` }] });
  assert.equal(res.status, 201);
  const shared = (await res.json()).libraries.find((l) => l.name === 'Shared');
  assert.deepEqual(shared.sources.map((s) => [s.type, s.name, s.count]), [['drive', 'Shared films', 3]]);

  let { movies } = await get(`/api/movies?library=${shared.id}`);
  const moon = movies.find((m) => m.path === `drive:${MOON}`);
  assert.equal(moon.name, 'Moon Walk (2001)');
  assert.equal(moon.duration, 600);
  assert.equal(moon.playable, true);
  assert.match(moon.thumb, /drive\.google\.com\/thumbnail\?id=/);
  assert.equal(movies.find((m) => /S01E02/.test(m.name)).playable, false, 'MKV doesn’t play in browsers');
  assert.deepEqual(movies.map((m) => m.in[0].rel).sort(), ['Moon Walk (2001).mp4', 'Season 1/Planet Tour S01E01.mp4', 'Season 1/Planet Tour S01E02.mkv']);

  // Two items: each film says which folder it came from.
  res = await post(`/api/libraries/${shared.id}`, { name: 'Everything', sources: [{ drive: FOLDER }, { folder: '' }] });
  assert.equal(res.status, 200);
  ({ movies } = await get(`/api/movies?library=${shared.id}`));
  assert.ok(movies.some((m) => m.in[0].rel === 'Local One.mp4' && m.in[0].colName === path.basename(films)));
  assert.ok(movies.some((m) => m.in[0].rel === 'Moon Walk (2001).mp4' && m.in[0].colName === 'Shared films'));

  // Any link can sit in a library too: a plain video link, checked when played.
  res = await post(`/api/libraries/${shared.id}`, { add: { link: 'https://cdn.example/Trailer.mp4' } });
  assert.equal(res.status, 200);
  const items = (await res.json()).libraries.find((l) => l.id === shared.id).items;
  assert.deepEqual(items.map((i) => i.type), ['drive', 'folder', 'link']);
  assert.equal((await post(`/api/libraries/${shared.id}`, { add: { link: 'https://cdn.example/Trailer.mp4' } })).status, 400, 'no duplicates');
  ({ movies } = await get(`/api/movies?library=${shared.id}`));
  assert.ok(movies.some((m) => m.path === 'url:https://cdn.example/Trailer.mp4' && m.name === 'Trailer'));
  res = await post(`/api/libraries/${shared.id}`, { remove: 'url:https://cdn.example/Trailer.mp4' });
  assert.equal((await res.json()).libraries.find((l) => l.id === shared.id).items.length, 2);

  // Hidden films stay listed for managing, marked.
  await post(`/api/libraries/${shared.id}`, { hide: `drive:${MOON}` });
  ({ movies } = await get(`/api/movies?library=${shared.id}`));
  assert.equal(movies.find((m) => m.path === `drive:${MOON}`).in[0].hidden, true);
  await post(`/api/libraries/${shared.id}`, { show: `drive:${MOON}` });
  ({ movies } = await get(`/api/movies?library=${shared.id}`));
  assert.equal(movies.find((m) => m.path === `drive:${MOON}`).in[0].hidden, false);

  res = await post(`/api/libraries/${shared.id}/delete`, {});
  assert.equal(res.status, 200);
  assert.ok(!(await res.json()).libraries.some((l) => l.id === shared.id));
});

test('a new PC folder is added only on the PC; others pick among known ones', async () => {
  let res = await post('/api/libraries', { name: 'Extra', sources: [{ path: extra }] }, TAILNET);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /on the PC itself/);
  res = await post('/api/libraries', { name: 'Extra', sources: [{ path: '/etc' }] });
  assert.equal(res.status, 400);
  res = await post('/api/libraries', { name: 'Extra', sources: [{ path: extra }] });
  assert.equal(res.status, 201);
  const lib = (await res.json()).libraries.find((l) => l.name === 'Extra');
  assert.equal(lib.sources[0].type, 'folder');
  // From a tailnet device: a known folder, yes.
  res = await post('/api/libraries', { name: 'Again', sources: [{ folder: lib.sources[0].id }] }, TAILNET);
  assert.equal(res.status, 201);
  const again = (await res.json()).libraries.find((l) => l.name === 'Again');
  assert.equal((await post(`/api/libraries/${again.id}/delete`, {}, TAILNET)).status, 200);
  // Not from the internet.
  assert.equal((await post('/api/libraries', { name: 'Nope', sources: [] }, INTERNET)).status, 403);
  assert.equal((await post(`/api/libraries/${lib.id}/delete`, {})).status, 200);
});

test('a room plays from the libraries it uses, and only those', async () => {
  let res = await post('/api/libraries', { name: 'Drive only', sources: [{ drive: FOLDER }] });
  const lib = (await res.json()).libraries.find((l) => l.name === 'Drive only');
  res = await post('/api/rooms', { name: 'Lib room', libraries: [lib.id, 'no-such-library'] });
  const room = await res.json();
  assert.deepEqual((await get(`/api/rooms/${room.id}`)).libraries, [lib.id]);

  let data = await get(`/api/movies?room=${room.id}`);
  assert.deepEqual(data.roomLibraries, [lib.id]);
  assert.ok(data.movies.every((m) => m.drive), 'only the Drive library’s films');

  const c = await client(room.id);
  c.send({ type: 'select', movie: 'Local One.mp4' });
  assert.match((await c.next((m) => m.type === 'error')).text, /this room’s libraries/);
  c.send({ type: 'select', movie: `drive:${MOON}`, play: true });
  const s = await c.next((m) => m.type === 'state' && m.movie === `drive:${MOON}`);
  assert.equal(s.media.title, 'Moon Walk (2001)');

  // Back to every library: the PC's films come back, and the room hears of it.
  c.clear();
  assert.equal((await post(`/api/rooms/${room.id}/libraries`, { libraries: null }, INTERNET)).status, 403);
  assert.equal((await post(`/api/rooms/${room.id}/libraries`, { libraries: null })).status, 200);
  await c.next((m) => m.type === 'library');
  data = await get(`/api/movies?room=${room.id}`);
  assert.ok(data.movies.some((m) => m.path === 'Local One.mp4'));
  c.send({ type: 'select', movie: 'Local One.mp4' });
  await c.next((m) => m.type === 'state' && m.movie === 'Local One.mp4');

  // Deleting a library takes it out of the rooms that used it.
  await post(`/api/rooms/${room.id}/libraries`, { libraries: [lib.id] });
  await post(`/api/libraries/${lib.id}/delete`, {});
  assert.equal((await get(`/api/rooms/${room.id}`)).libraries, null);
  c.close();
});

test('a Drive MKV is marked for each device to get ready; an MP4 is not', () => {
  assert.equal(driveMedia('a'.repeat(25), { name: 'Film.mkv', size: 9, type: 'video/x-matroska' }, 'k').prepare, true);
  assert.equal(driveMedia('a'.repeat(25), { name: 'Film.mp4', size: 9, type: 'video/mp4' }, 'k').prepare, false);
  assert.equal(driveMedia('a'.repeat(25), null, 'k').prepare, false, 'unknown: just try it');
});

test('the remuxer is served for the page, its add-ons pointed at it', async () => {
  const main = await fetch(`${base}/vendor/mediabunny/mediabunny.mjs`);
  assert.equal(main.status, 200);
  assert.match(main.headers.get('content-type'), /javascript/);
  await main.arrayBuffer();
  for (const name of ['ac3', 'dts', 'aac-encoder']) {
    const text = await (await fetch(`${base}/vendor/mediabunny/${name}.mjs`)).text();
    assert.ok(text.includes('from"./mediabunny.mjs"'), name);
    assert.ok(!/from\s*["']mediabunny["']/.test(text), name);
  }
  assert.equal((await fetch(`${base}/vendor/../server.js`)).status, 404);
  assert.equal((await fetch(`${base}/vendor/nothing.mjs`)).status, 404);
  assert.equal((await fetch(`${base}/vendor/hls.min.js`)).status, 200);
});
