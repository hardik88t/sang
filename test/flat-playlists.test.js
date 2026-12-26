// Flat and imported playlists on the PC's Sang: a playlist follows one PC
// folder, Drive folder or YouTube playlist, or is a list of videos. YouTube is a
// stand-in; the settings file starts with a playlist from before this.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `sang-${n}-`));
const films = tmp('films');
for (const f of ['Show 10.mp4', 'Show 2.mp4', 'Show 1.mp4']) fs.writeFileSync(path.join(films, f), 'x');
fs.writeFileSync(path.join(films, 'notes.txt'), 'x');
const conf = path.join(tmp('conf'), 'settings.json');
fs.writeFileSync(conf, JSON.stringify({ libraries: [
  { id: 'films', name: 'Films', sources: [{ folder: '' }], hidden: [] },
  { id: 'mixed', name: 'Mixed', sources: [{ yt: 'abcdefghij1', title: 'One' }, { folder: '' }], hidden: ['Show 10.mp4'] },
] }));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${PORT}`;
const LIST = 'PLmoonwalks0001';
const youtube = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/feed' || u.searchParams.get('playlist_id') !== LIST) { res.writeHead(404); return res.end('{}'); }
  res.end(`<feed><title>Moon walks</title>${Array.from({ length: 15 }, (_, n) => `<entry><yt:videoId>walkwalk${String(n).padStart(3, '0')}</yt:videoId><title>Walk ${n}</title></entry>`).join('')}</feed>`);
});
let proc;
before(async () => {
  await new Promise((r) => youtube.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SANG_DIR: tmp('made'), MOVIES_DIR: films, XDG_STATE_HOME: tmp('state'), XDG_CONFIG_HOME: tmp('xdg'), SANG_SETTINGS_FILE: conf, SANG_DRIVE_KEY: '', SANG_YOUTUBE_KEY: '', SANG_YOUTUBE_API: `http://127.0.0.1:${youtube.address().port}` },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((r) => proc.stdout.once('data', r));
});
after(() => { proc.kill(); youtube.close(); fs.rmSync(films, { recursive: true, force: true }); });

const post = async (p, body, headers = {}) => { const res = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: res.status, ...await res.json() }; };
const get = async (p) => (await fetch(base + p)).json();
const lib = async (id) => (await get('/api/libraries')).libraries.find((l) => l.id === id);

test('a PC folder’s playlist shows the folder, and refuses changes', async () => {
  for (const change of [{ add: { link: 'https://cdn.example/A.mp4' } }, { remove: 'folder:' }, { sources: [] }, { move: { media: 'folder:', to: 0 } }]) {
    const res = await post('/api/libraries/films', change);
    assert.equal(res.status, 400);
    assert.match(res.error, /shows what’s in its PC folder/);
  }
  assert.equal((await post('/api/libraries/films', { name: 'All films' })).status, 200);
});

test('a YouTube playlist is a playlist of its own; without a key it says it isn’t all there', async () => {
  const res = await post('/api/libraries', { add: { link: `https://www.youtube.com/playlist?list=${LIST}` } });
  assert.equal(res.status, 201);
  const l = res.libraries.find((x) => x.id === res.made);
  assert.deepEqual([l.name, l.items.map((i) => [i.type, i.count, i.partial])], ['Moon walks', [['ytPlaylist', 15, 'nokey']]]);
  const { movies } = await get(`/api/movies?library=${l.id}`);
  assert.deepEqual(movies.map((m) => m.in[0].n), Array.from({ length: 15 }, (_, n) => n));
  assert.equal((await post(`/api/libraries/${l.id}`, { add: { link: 'https://cdn.example/A.mp4' } })).status, 400);
  assert.match((await post('/api/libraries', { name: 'Again', add: { link: `https://www.youtube.com/playlist?list=${LIST}` } })).error, /already have that, as “Moon walks”/);
  assert.equal((await post('/api/media/resolve', { link: `https://www.youtube.com/playlist?list=${LIST}` })).status, 400);
});

test('one’s own holds films from the PC’s folders and links, never a folder', async () => {
  const res = await post('/api/libraries', { name: 'Mix', videos: [{ link: 'https://youtu.be/abcdefghij2', title: 'Two' }, { film: 'Show 2.mp4' }] });
  assert.equal(res.status, 201);
  assert.deepEqual((await lib('mix')).items.map((i) => [i.type, i.name, i.missing]), [['youtube', 'Two', undefined], ['film', 'Show 2', false]]);
  assert.deepEqual((await get('/api/movies?library=mix')).movies.map((m) => m.path).sort(), ['Show 2.mp4', 'yt:abcdefghij2']);
  for (const film of ['notes.txt', '../settings.json', '/etc/passwd', '.hidden/a.mp4', 'Gone.mp4']) assert.equal((await post('/api/libraries/mix', { add: { film } })).status, 400, film);
  assert.equal((await post('/api/libraries/mix', { add: { folder: '' } })).status, 400);
  assert.equal((await post('/api/libraries/mix', { add: { film: 'Show 1.mp4' } }, { 'X-Forwarded-For': '203.0.113.9' })).status, 403, 'not from the internet');
  // Copied from the folder's playlist, in order, once each.
  const copied = await post('/api/libraries/mix', { add: { playlist: 'films' } });
  assert.deepEqual([copied.added, copied.left], [2, 0]);
  assert.deepEqual((await lib('mix')).items.map((i) => i.name), ['Two', 'Show 2', 'Show 1', 'Show 10']);
  assert.equal((await post('/api/libraries/mix', { add: { playlist: 'films' } })).status, 400);
  assert.equal((await post('/api/libraries/mix', { remove: 'film:Show 2.mp4' })).status, 200);
  assert.equal((await lib('mix')).items.length, 3);
});

test('a playlist from before that mixes a folder and videos still works', async () => {
  assert.deepEqual((await lib('mixed')).items.map((i) => i.type), ['youtube', 'folder']);
  assert.equal((await post('/api/libraries/mixed', { add: { link: 'https://cdn.example/A.mp4' } })).status, 200);
  const res = await post('/api/libraries', { name: 'Flat', add: { playlist: 'mixed' } });
  assert.deepEqual(res.libraries.find((l) => l.id === 'flat').items.map((i) => i.name), ['One', 'Show 1', 'Show 2', 'A'], 'its hidden film stays out');
});

test('one’s own playlist: a video renamed, and many taken out at once', async () => {
  const link = (n) => `https://cdn.example/${n}.mp4`;
  const { made } = await post('/api/libraries', { name: 'Names', videos: ['a', 'b', 'c'].map((n) => ({ link: link(n), title: n })) });
  const items = async (body) => (await post(`/api/libraries/${made}`, body)).libraries.find((l) => l.id === made).items;
  const [a, b] = await items({ name: 'Names' });
  assert.deepEqual((await items({ rename: { media: a.key, title: ' The  first ' } })).map((x) => x.name), ['The first', 'b', 'c']);
  assert.match((await post(`/api/libraries/${made}`, { rename: { media: a.key, title: ' ' } })).error, /name/);
  assert.deepEqual((await items({ remove: [a.key, b.key] })).map((x) => x.name), ['c']);
});
