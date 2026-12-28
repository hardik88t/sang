// Dedicated Video details & management page tests for both hosted Sang and PC Sang:
// audio track upload/stream/delete, /api/play & room sync wiring, validation,
// unconfigured R2 fallback, and PC path-traversal / internet-visitor enforcement.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { encodeVideoKey } from '../audio-format.js';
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

function memoryBucket() {
  const files = new Map();
  return {
    files,
    async put(key, value) {
      const buf = Buffer.from(value instanceof Uint8Array ? value : await new Response(value).arrayBuffer());
      files.set(key, buf);
    },
    async head(key) {
      const buf = files.get(key);
      return buf ? { key, size: buf.length } : null;
    },
    async get(key, opts) {
      const buf = files.get(key);
      if (!buf) return null;
      const slice = opts?.range
        ? buf.subarray(opts.range.offset, opts.range.offset + opts.range.length)
        : buf;
      return { key, size: buf.length, body: new Response(slice).body };
    },
    async delete(keys) {
      for (const k of [].concat(keys)) files.delete(k);
    },
  };
}

const migrations = path.join(root, 'worker', 'migrations');
const migrate = (db) => {
  for (const f of fs.readdirSync(migrations).sort()) {
    db.exec(fs.readFileSync(path.join(migrations, f), 'utf8'));
  }
};

// -------------------- Hosted Sang tests --------------------

let env, db, ashaCookie;
beforeEach(async () => {
  if (!sqlite) return;
  db = new sqlite.DatabaseSync(':memory:');
  migrate(db);
  env = {
    DB: d1(db),
    FILMS: memoryBucket(),
    ROOMS: {
      idFromName: (n) => n,
      get: () => ({ fetch: async () => Response.json({ ok: true }) }),
    },
    SANG_SETUP_CODE: 'setup',
    SANG_SIGNUPS: 'open',
    SANG_PUBLIC_URL: 'https://sang.example',
    SANG_DRIVE_KEY: 'k',
  };
  db.prepare('INSERT INTO users (id, username, pass_hash, salt, iterations, role, created_at) VALUES (1, ?, ?, ?, 1, ?, 0)')
    .run('asha', 'x', 'x', 'user');
  const { startSession } = await import('../worker/src/auth.js');
  ashaCookie = `sang_session=${await startSession(env, 1)}`;
});

const wcall = (p, body, opts = {}) => {
  const method = opts.method || (body !== undefined ? 'POST' : 'GET');
  return worker.fetch(new Request(`https://sang.example${p}`, {
    method,
    headers: {
      cookie: ashaCookie,
      ...(body !== undefined && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}),
      ...opts.headers,
    },
    body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
  }), env, { waitUntil: () => {} });
};

test('hosted: YouTube item accepts all 7 audio formats, streams with Range, deletes cleanly, and cleans up R2 on media delete', skip, async () => {
  db.prepare('INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)')
    .run('yt0001', 'youtube', 'testVid1001', 'Demo Video', '{}', Date.now(), 'private', 'a'.repeat(24));

  const formats = [
    ['track_1.m4a', 'audio/mp4', ''],
    ['track_2.mp3', 'audio/mpeg', ''],
    ['track_3.wav', 'audio/wav', ''],
    ['track_4.ogg', 'audio/ogg', ''],
    ['track_5.opus', 'audio/ogg', ''],
    ['track_6.aac', 'audio/aac', ''],
    ['track_7.flac', 'audio/flac', ''],
  ];
  const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const createdIds = [];
  for (const [name, type, label] of formats) {
    const q = new URLSearchParams({ name, ...(label ? { label } : {}) });
    const res = await wcall(`/api/media/yt0001/audio?${q}`, bytes, { headers: { 'Content-Type': type } });
    assert.equal(res.status, 201, name);
    const data = await res.json();
    createdIds.push(data.track.id);
    assert.ok(data.track.label.startsWith('track '), data.track.label);
  }
  assert.equal(env.FILMS.files.size, 7);

  // Range streaming & HEAD.
  const firstId = createdIds[0];
  const rangeRes = await wcall(`/api/media/yt0001/audio/${firstId}`, undefined, { headers: { Range: 'bytes=2-5' } });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(rangeRes.headers.get('Content-Range'), 'bytes 2-5/10');
  assert.deepEqual(new Uint8Array(await rangeRes.arrayBuffer()), new Uint8Array([2, 3, 4, 5]));
  const headRes = await wcall(`/api/media/yt0001/audio/${firstId}`, undefined, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('Content-Length'), '10');

  // Delete one track removes R2 object.
  const delRes = await wcall(`/api/media/yt0001/audio/${firstId}/delete`, {});
  assert.equal(delRes.status, 200);
  assert.equal(env.FILMS.files.size, 6);

  // Deleting the media item removes remaining R2 audio objects.
  const rmMedia = await wcall('/api/media/yt0001/delete', {});
  assert.equal(rmMedia.status, 200);
  assert.equal(env.FILMS.files.size, 0);
});

test('hosted: audio upload validation and graceful unconfigured R2 handling', skip, async () => {
  db.prepare('INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)')
    .run('yt0002', 'youtube', 'testVid1002', 'Demo Two', '{}', Date.now(), 'private', 'b'.repeat(24));

  // Empty file.
  assert.equal((await wcall('/api/media/yt0002/audio?name=empty.mp3', new Uint8Array(0), { headers: { 'Content-Type': 'audio/mpeg' } })).status, 400);
  // HTML disguised as .mp3.
  const html = new TextEncoder().encode('<!doctype html><html><body>no</body></html>');
  assert.equal((await wcall('/api/media/yt0002/audio?name=fake.mp3', html, { headers: { 'Content-Type': 'audio/mpeg' } })).status, 400);
  // Unsupported extension.
  assert.equal((await wcall('/api/media/yt0002/audio?name=notes.txt', new Uint8Array([1, 2]), { headers: { 'Content-Type': 'text/plain' } })).status, 400);
  // Oversized Content-Length.
  assert.equal((await wcall('/api/media/yt0002/audio?name=huge.mp3', new Uint8Array([1, 2]), {
    headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(101 * 1024 * 1024) },
  })).status, 413);

  // Unconfigured R2: /api/me, /api/video, and upload report unavailable gracefully.
  delete env.FILMS;
  const me = await (await wcall('/api/me')).json();
  assert.equal(me.audioUpload, false);
  const video = await (await wcall('/api/video?id=yt0002')).json();
  assert.equal(video.audioStorage, false);
  assert.equal((await wcall('/api/media/yt0002/audio?name=ok.mp3', new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/mpeg' } })).status, 503);
});

test('hosted: video inside owned followed playlist materializes media row on upload, and /api/play + Room DO carry audioTracks', skip, async () => {
  const ytId = 'testVid1003';
  db.prepare('INSERT INTO youtube_playlists (id, name, videos, partial, listed_at) VALUES (?, ?, ?, NULL, ?)')
    .run('PLtest01', 'My YT List', JSON.stringify([{ id: ytId, title: 'Playlist Clip' }]), Date.now());
  db.prepare('INSERT INTO media (id, owner_id, kind, ref, title, info, created_at, visibility, share_key) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)')
    .run('srcyt01', 'youtube_playlist', 'PLtest01', 'My YT List', '{}', Date.now(), 'private', 'c'.repeat(24));
  db.prepare('INSERT INTO libraries (id, name, owner_id, sources, hidden, created_at, visibility, share_key) VALUES (?, ?, 1, ?, ?, ?, ?, ?)')
    .run('yt-lib-1', 'My YT List', '[]', '[]', Date.now(), 'private', 'd'.repeat(24));
  db.prepare('INSERT INTO library_items (library_id, media_id, position, added_at) VALUES (?, ?, 0, ?)')
    .run('yt-lib-1', 'srcyt01', Date.now());

  const enc = encodeVideoKey(`yt:${ytId}`);
  const details = await (await wcall(`/api/video?id=${enc}`)).json();
  assert.equal(details.owned, true);
  assert.equal(details.canManageAudio, true);
  assert.deepEqual(details.lists, ['yt-lib-1']);

  const up = await wcall(`/api/media/${enc}/audio?name=hindi_dub.m4a`, new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'audio/mp4' } });
  assert.equal(up.status, 201);
  const upData = await up.json();
  assert.ok(upData.mediaId);
  assert.equal(upData.track.label, 'hindi dub');

  // Room DO loads audioTracks for YouTube, responds to /has-audio, and preserves them across hibernation.
  const store = new Map();
  const storage = {
    get: async (k) => structuredClone(store.get(k)),
    put: async (k, v) => { store.set(k, structuredClone(v)); },
    delete: async (k) => store.delete(k),
    deleteAll: async () => store.clear(),
  };
  const room = new Room({ storage, getWebSockets: () => [] }, env);
  await room.load('room-1', 'Room 1');
  await room.loadAudio({ account: 'asha' }, `yt:${ytId}`, 'youtube', ytId);
  const m = room.media(`yt:${ytId}`);
  assert.equal(m.audioTracks.length, 1);
  assert.equal(m.audioTracks[0].label, 'hindi dub');
  assert.match(m.audioTracks[0].src, /\?room=room-1$/);

  room.room.movie = `yt:${ytId}`;
  const hasRes = await room.fetch(new Request(`https://room/has-audio?track=${upData.track.id}`, {
    headers: { 'X-Sang-Room': 'room-1', 'X-Sang-Room-Name': 'Room 1' },
  }));
  assert.deepEqual(await hasRes.json(), { ok: true });
  clearTimeout(room.saving);

  // Simulate hibernation wake-up.
  store.set('room', { id: 'room-1', name: 'Room 1', movie: `yt:${ytId}`, pos: 0, rate: 1, playing: false, chat: [], queue: [], known: room.known });
  const woken = new Room({ storage, getWebSockets: () => [] }, env);
  await woken.load('room-1', 'Room 1');
  assert.equal(woken.media(`yt:${ytId}`).audioTracks.length, 1);

  // Direct link & /api/play wiring (using global fetch stub for oEmbed).
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    const s = String(u);
    if (s.includes('youtube.com/oembed')) return Response.json({ title: 'Playlist Clip' });
    return prevFetch(u);
  };
  try {
    const playRes = await wcall('/api/play', { movie: `yt:${ytId}` });
    assert.equal(playRes.status, 200);
    const playData = await playRes.json();
    assert.equal(playData.media.audioTracks.length, 1);
    assert.equal(playData.media.audioTracks[0].label, 'hindi dub');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

// -------------------- PC Sang (server.js) tests --------------------

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const filmsDir = tmp('wp-vp-films-');
const stateDir = tmp('wp-vp-state-');
const sangDir = tmp('wp-vp-sang-');
const confDir = tmp('wp-vp-conf-');
fs.writeFileSync(path.join(filmsDir, 'Local Film.mp4'), '0123456789');
fs.writeFileSync(path.join(filmsDir, 'Local Film.Commentary.m4a'), 'sidecar');
fs.writeFileSync(path.join(filmsDir, 'notes.txt'), 'nope');
fs.writeFileSync(path.join(filmsDir, '.hidden.mp4'), 'nope');

const PORT = 22000 + Math.floor(Math.random() * 18000);
const pcBase = `http://127.0.0.1:${PORT}`;
const MOON = 'moon'.padEnd(28, '2');
const YT_ID = 'pcVid000001';
const site = http.createServer((req, res) => {
  if (req.url.startsWith(`/files/${MOON}`)) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ name: 'Drive Clip.mp4', mimeType: 'video/mp4', size: '12', md5Checksum: 'abc' }));
  }
  if (req.url === '/Direct.mp4') {
    res.writeHead(206, { 'Content-Type': 'video/mp4' });
    return res.end('x');
  }
  res.writeHead(404);
  res.end();
});

let proc, siteBase;
before(async () => {
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  siteBase = `http://127.0.0.1:${site.address().port}`;
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      MOVIES_DIR: filmsDir,
      SANG_DIR: sangDir,
      XDG_STATE_HOME: stateDir,
      SANG_SETTINGS_FILE: path.join(confDir, 'settings.json'),
      SANG_DRIVE_KEY: 'test-key',
      SANG_DRIVE_API: siteBase,
      SANG_ALLOW_LOCAL_LINKS: '1',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => proc.stdout.once('data', resolve));
});

after(() => {
  proc?.kill();
  site.close();
  for (const d of [filmsDir, stateDir, sangDir, confDir]) fs.rmSync(d, { recursive: true, force: true });
});

test('PC Sang: /api/video refuses traversal, dotfiles, and non-video files', async () => {
  for (const badKey of ['../secret.mp4', '.hidden.mp4', 'notes.txt', '@nope/film.mp4']) {
    const res = await fetch(`${pcBase}/api/video?id=${encodeURIComponent(encodeVideoKey(badKey))}`);
    assert.equal(res.status, 404, badKey);
  }
  assert.equal((await fetch(`${pcBase}/api/video?id=not-a-key`)).status, 404);
  assert.equal((await fetch(`${pcBase}/api/me`)).status, 200);
  const me = await (await fetch(`${pcBase}/api/me`)).json();
  assert.equal(me.audioUpload, true);
});

test('PC Sang: upload, Range stream, /api/play merge, WebSocket room state, internet 403, and delete', async () => {
  const filmId = encodeVideoKey('Local Film.mp4');
  const ytIdEnc = encodeVideoKey(`yt:${YT_ID}`);
  const driveIdEnc = encodeVideoKey(`drive:${MOON}`);
  const linkIdEnc = encodeVideoKey(`url:${siteBase}/Direct.mp4`);

  // Sidecar shows up on PC film details.
  const filmDetails = await (await fetch(`${pcBase}/api/video?id=${filmId}`)).json();
  assert.equal(filmDetails.type, 'film');
  assert.equal(filmDetails.audioTracks.length, 1);
  assert.equal(filmDetails.audioTracks[0].source, 'sidecar');
  assert.equal(filmDetails.audioTracks[0].label, 'Commentary');
  assert.equal(filmDetails.visibility, undefined);

  // Upload audio to PC film, YouTube, Drive, and direct link.
  const audioBytes = Buffer.from('0123456789abcdef');
  const upFilm = await fetch(`${pcBase}/api/video/audio?id=${encodeURIComponent(filmId)}&name=hindi_dub.mp3&label=Hindi%20dub`, {
    method: 'POST', headers: { 'Content-Type': 'audio/mpeg' }, body: audioBytes,
  });
  assert.equal(upFilm.status, 201);
  const { track: filmTrack } = await upFilm.json();

  // Stored inside temp XDG_STATE_HOME.
  assert.ok(fs.existsSync(path.join(stateDir, 'watch-party', 'audio', `${filmTrack.id}.mp3`)));

  // Range request on uploaded audio.
  const rng = await fetch(`${pcBase}${filmTrack.src}`, { headers: { Range: 'bytes=4-7' } });
  assert.equal(rng.status, 206);
  assert.equal(await rng.text(), '4567');

  // /api/play merges disk sidecar + uploaded track.
  const playFilm = await (await fetch(`${pcBase}/api/play`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ movie: 'Local Film.mp4' }),
  })).json();
  assert.deepEqual(playFilm.media.audioTracks.map((t) => t.label), ['Commentary', 'Hindi dub']);

  // Upload audio to YouTube and Drive and direct link.
  for (const [enc, label] of [[ytIdEnc, 'YT dub'], [driveIdEnc, 'Drive dub'], [linkIdEnc, 'Link dub']]) {
    const r = await fetch(`${pcBase}/api/video/audio?id=${encodeURIComponent(enc)}&name=dub.m4a&label=${encodeURIComponent(label)}`, {
      method: 'POST', headers: { 'Content-Type': 'audio/mp4' }, body: audioBytes,
    });
    assert.equal(r.status, 201, label);
  }
  const ytDet = await (await fetch(`${pcBase}/api/video?id=${ytIdEnc}`)).json();
  assert.equal(ytDet.audioTracks[0].label, 'YT dub');
  const driveDet = await (await fetch(`${pcBase}/api/video?id=${driveIdEnc}`)).json();
  assert.equal(driveDet.audioTracks[0].label, 'Drive dub');
  const linkPlay = await (await fetch(`${pcBase}/api/play`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link: `${siteBase}/Direct.mp4` }),
  })).json();
  assert.equal(linkPlay.media.audioTracks[0].label, 'Link dub');

  // WebSocket room receives merged audioTracks.
  const room = await (await fetch(`${pcBase}/api/rooms`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Audio Room' }),
  })).json();
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room.id}`);
  let state;
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'state') state = m; });
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'hello', name: 'Asha' }));
  ws.send(JSON.stringify({ type: 'select', movie: 'Local Film.mp4' }));
  for (let i = 0; i < 100 && state?.movie !== 'Local Film.mp4'; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(state.media.audioTracks.map((t) => t.label), ['Commentary', 'Hindi dub']);
  ws.close();

  // Delete removes file and track entry.
  const del = await fetch(`${pcBase}/api/video/audio/${filmTrack.id}/delete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(del.status, 200);
  assert.equal(fs.existsSync(path.join(stateDir, 'watch-party', 'audio', `${filmTrack.id}.mp3`)), false);
  assert.equal((await fetch(`${pcBase}${filmTrack.src}`)).status, 404);

  // Internet visitor (X-Forwarded-For without Tailscale-User-Login) gets 403.
  const netUp = await fetch(`${pcBase}/api/video/audio?id=${encodeURIComponent(filmId)}&name=nope.mp3`, {
    method: 'POST',
    headers: { 'Content-Type': 'audio/mpeg', 'X-Forwarded-For': '203.0.113.9' },
    body: audioBytes,
  });
  assert.equal(netUp.status, 403);
  const netDel = await fetch(`${pcBase}/api/video/audio/${ytDet.audioTracks[0].id}`, {
    method: 'DELETE',
    headers: { 'X-Forwarded-For': '203.0.113.9' },
  });
  assert.equal(netDel.status, 403);

  // SPA route serves index.html when apps/web/dist/index.html exists.
  if (fs.existsSync(path.join(root, 'apps', 'web', 'dist', 'index.html'))) {
    const spa = await fetch(`${pcBase}/video/${filmId}`);
    assert.equal(spa.status, 200);
    assert.match(spa.headers.get('content-type') || '', /text\/html/);
  }
});
