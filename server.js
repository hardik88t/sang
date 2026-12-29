// Sang: one HTTP server that serves the page, streams movies from a
// local folder (with range requests), and keeps the browsers in each room in
// sync over a WebSocket.
import './env.js';                     // .env first: everything below reads it
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import { WebSocketServer } from 'ws';
import { parseLink, addLink, getLink, linkInfo, serveLink, LinkError } from './links.js';
import { createConverter } from './convert.js';
import { VENDOR, vendorFile } from './vendor.js';
import { parseYouTube, createYouTube, YouTubeError } from './youtube.js';
import { parseDrive, parseDriveFolder, createDrive, DriveError } from './drive.js';
import { DRIVE_PLAYABLE, driveThumb, parseMediaLink, linkTitle, linkOfKey } from './sources.js';
import { createGate, visitorKind, LOGIN_PAGE, CLOSED_PAGE } from './gate.js';
import { createSettings, LIBRARY_ID, MAX_ITEMS, sourceKey, cleanSource, isFolderSource, followed } from './settings.js';
import { createRoomEngine, keepTrail, makeRoom, people, headcount, cleanMax, newMax, cleanRules, readRules, siteRules, BAD_RULES, running, position, cleanName, text, num, SPEEDS, TIMING } from './room.js';
import { addressKey } from './address.js';
import { loadSecret, hashPassword, checkPassword, cookieName, signRoom, verifyRoom, parseCookies, setCookie, createLimiter, clientAddress, COOKIE_DAYS, isAdmin } from './auth.js';
import { AUDIO_FORMATS, AUDIO_TRACK_ID, MAX_PC_AUDIO_BYTES, MAX_AUDIO_TRACKS, cleanAudioLabel, resolveAudioFormat, looksUnsafeAudio, decodeVideoKey } from './audio-format.js';

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOVIES_DIR = path.resolve(expandHome(process.env.MOVIES_DIR || path.join(HERE, 'media')));
const WEB_DIST_DIR = path.join(HERE, 'apps', 'web', 'dist');
const PUBLIC_DIR = fs.existsSync(path.join(WEB_DIST_DIR, 'index.html')) ? WEB_DIST_DIR : path.join(HERE, 'public');
const IS_SPA = PUBLIC_DIR === WEB_DIST_DIR;

const VIDEO_EXT = new Set(['.mp4', '.m4v', '.webm', '.mov', '.mkv', '.ogv']);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.vtt': 'text/vtt; charset=utf-8',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp3': 'audio/mpeg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
};
const AUDIO_EXT = new Set(Object.keys(AUDIO_FORMATS));
const MEDIA_EXT = new Set([...VIDEO_EXT, '.vtt', ...AUDIO_EXT]);
const hasDotSegment = (p) => String(p || '').split(/[\\/]/).some((s) => s.startsWith('.'));

// "WEBVTT English" names the track in its first line.
function vttLabel(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(80);
    const n = fs.readSync(fd, buf, 0, 80, 0);
    fs.closeSync(fd);
    const m = buf.toString('utf8', 0, n).replace(/^\uFEFF/, '').match(/^WEBVTT[ \t]+-?[ \t]*([^\r\n]{1,40})/);
    return m ? m[1].trim() : 'Subtitles';
  } catch { return 'Subtitles'; }
}

// Extra tracks that sit next to a video: "Film.vtt" and "Film.Hindi.vtt" are
// subtitles, "Film.English.m4a" is another language to listen in.
function sidecars(fullVideo) {
  const dir = path.dirname(fullVideo);
  const base = path.basename(fullVideo, path.extname(fullVideo));
  const subtitles = [], audio = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { names = []; }
  for (const n of names.sort()) {
    if (n.startsWith('.') || !n.startsWith(base + '.')) continue;
    const ext = path.extname(n).toLowerCase();
    const label = n.slice(base.length + 1, -ext.length);
    if (label.includes('/')) continue;
    if (ext === '.vtt') subtitles.push({ label: label || vttLabel(path.join(dir, n)), file: n });
    else if (AUDIO_EXT.has(ext) && label) audio.push({ label, file: n });
  }
  // "Film.vtt" (label empty) first, as the default.
  subtitles.sort((a, b) => (a.file === base + '.vtt' ? -1 : b.file === base + '.vtt' ? 1 : 0));
  return { subtitles, audio };
}

function expandHome(p) {
  return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}

// Resolve a path below root, refusing anything that escapes it.
function safeJoin(root, rel) {
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const full = path.resolve(root, '.' + path.sep + decoded);
  return full === root || full.startsWith(root + path.sep) ? full : null;
}

async function listMovies() {
  const out = [];
  async function walk(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      // A library folder inside another is listed as itself.
      if (e.isDirectory()) { if (!roots().some((r) => r.dir === full && r !== root)) await walk(full); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (!VIDEO_EXT.has(ext)) continue;
      const rel = prefix + path.relative(root.dir, full).split(path.sep).join('/');
      const vtt = full.slice(0, -ext.length) + '.vtt';
      out.push({
        path: rel,
        name: path.basename(e.name, ext),
        subtitles: fs.existsSync(vtt) ? rel.slice(0, -ext.length) + '.vtt' : null,
        ...(await converter.describe(rel, full)),
      });
    }
  }
  let root, prefix;
  for (root of roots()) {
    prefix = prefixOf(root);
    await walk(root.dir);
  }
  return out.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}

const fileTag = (stat) => `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

async function sendFile(req, res, file, cacheControl, extraHeaders = {}) {
  let stat;
  try { stat = await fsp.stat(file); } catch { return notFound(res); }
  if (!stat.isFile()) return notFound(res);

  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = stat.size;
  // The ETag names this exact file: a phone saving a film in pieces checks
  // every piece against it, so a replaced file never mixes with the old one.
  const etag = fileTag(stat);
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cacheControl, ETag: etag, 'Last-Modified': stat.mtime.toUTCString(), ...extraHeaders };
  let start = 0, end = size - 1, status = 200;

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === '' && m[2] === '')) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    if (m[1] === '') {                       // bytes=-500: the last 500 bytes
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2] !== '') end = Math.min(Number(m[2]), size - 1);
    }
    if (start >= size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }

  headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

// A small JSON body. Only application/json: a form on another site can't send
// that without the browser asking this server first, which it never allows.
function readJson(req, limit = 4096) {
  return new Promise((resolve) => {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return resolve(null);
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.destroy(); resolve(null); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

// DNS rebinding: a page on another site can point its own name at this PC's
// address, and its requests then reach Sang as if from this PC. Only names
// Sang is really reached by are answered: localhost, IP addresses, Tailscale
// names (*.ts.net), this PC's own name (and <name>.local), and any listed in
// SANG_ALLOWED_HOSTS (comma-separated).
const HOST_NAMES = new Set(['localhost', os.hostname().toLowerCase(), `${os.hostname().toLowerCase()}.local`,
  ...String(process.env.SANG_ALLOWED_HOSTS || '').split(',').map((h) => h.trim().toLowerCase().replace(/\.$/, '')).filter(Boolean)]);
function hostAllowed(req) {
  const raw = String(req.headers.host || '').trim().toLowerCase();
  if (!raw) return true;                      // no Host at all (HTTP/1.0 tools): not a browser
  const v6 = /^\[([0-9a-f:.]+)\](?::\d{1,5})?$/.exec(raw);
  if (v6) return net.isIPv6(v6[1]);
  const m = /^([^:]+)(?::\d{1,5})?$/.exec(raw);
  if (!m) return false;
  const name = m[1].replace(/\.$/, '');
  return net.isIPv4(name) || HOST_NAMES.has(name) || name.endsWith('.ts.net');
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    console.error('request:', req.method, req.url, err);
    if (!res.headersSent && !res.destroyed) sendJson(res, 500, { error: 'Something went wrong' });
    else res.destroy();
  });
});
// One bad request or message must never end the server.
process.on('unhandledRejection', (err) => console.error('unhandled rejection:', err));

async function route(req, res) {
  if (!hostAllowed(req)) {
    res.writeHead(421, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end('Unknown host name');
  }
  const url = new URL(req.url, 'http://x');
  // Sang's one password (gate.js), and the admin API for this PC (admin.js).
  if (url.pathname === '/api/site/login') return siteLogin(req, res);
  if (url.pathname === '/api/site') return siteAdmin(req, res);
  if (url.pathname.startsWith('/api/admin/')) return adminApi(req, res, url);
  const why = gate.refusal(req);
  if (why) return askSitePassword(req, res, url, why);
  if (url.pathname === '/api/progress' && req.method === 'POST') {
    const body = await readJson(req);
    if (body && typeof body.movie === 'string' && !/^(p2p|link):/.test(body.movie)) {
      // `at` puts a removed entry back where it was (Undo); never in the future.
      const entry = { movie: body.movie, pos: Math.max(0, Math.floor(num(body.pos) || 0)), at: Math.min(Date.now(), num(body.at) || Date.now()) };
      if (num(body.duration) > 0) entry.duration = Math.floor(num(body.duration));
      unmark([entry.movie]);
      for (const room of rooms.values()) if (room.forgot === entry.movie) room.forgot = null;
      recent = [entry, ...recent.filter((r) => r.movie !== entry.movie)].sort((a, b) => b.at - a.at).slice(0, 12);
      saveRecent();
    }
    return sendJson(res, 200, { ok: true });
  }
  // Take one off Continue watching, which every device of this Sang shares.
  if (url.pathname === '/api/progress/forget' && req.method === 'POST') {
    const body = await readJson(req);
    if (!body || typeof body.movie !== 'string' || !body.movie) return sendJson(res, 400, { error: 'Which video?' });
    forgetRecent(body.movie);
    return sendJson(res, 200, { ok: true });
  }
  // Mark many videos as watched, or as not: { videos: [{ movie }], watched }.
  if (url.pathname === '/api/progress/watched' && req.method === 'POST') {
    const body = await readJson(req, 1_048_576);
    const keys = (Array.isArray(body?.videos) ? body.videos : []).map((v) => text(v?.movie)).filter((k) => k && k.length <= 2100 && !/^(p2p|link):/.test(k)).slice(0, 2000);
    if (!keys.length || typeof body.watched !== 'boolean') return sendJson(res, 400, { error: 'Which videos?' });
    unmark(keys);
    if (body.watched) {
      marked = [...keys, ...marked].slice(0, 5000);
      saveMarked();
    } else {
      recent = recent.map((r) => (keys.includes(r.movie) ? { ...r, pos: 0 } : r));
      saveRecent();
    }
    return sendJson(res, 200, { ok: true });
  }
  if (url.pathname.startsWith('/api/rooms')) return roomsApi(req, res, url);
  if (url.pathname.startsWith('/api/libraries') && req.method === 'POST') return librariesApi(req, res, url);
  // A pasted link as a media item, for a device's own "Your media" list (this
  // Sang has no accounts, so the list stays on the device).
  if (url.pathname === '/api/media/resolve' && req.method === 'POST') {
    if (!canManage(req)) return sendJson(res, 403, { error: 'Not from the internet' });
    const body = await readJson(req, 4096);
    let src;
    try { src = await linkSource(body?.link, body?.title); } catch (err) { return sendJson(res, 400, { error: err.message }); }
    if (isFolderSource(src)) return sendJson(res, 400, { error: 'That’s a playlist: add it as one' });
    return sendJson(res, 200, { item: sourceView(src) });
  }
  if (url.pathname === '/api/video/audio' && req.method === 'POST') return uploadVideoAudio(req, res, url);
  const audioDelMatch = /^\/api\/video\/audio\/([a-f0-9]{16,32})(?:\/(delete))?\/?$/.exec(url.pathname);
  if (audioDelMatch && ((audioDelMatch[2] === 'delete' && req.method === 'POST') || (!audioDelMatch[2] && req.method === 'DELETE'))) {
    return deleteVideoAudio(req, res, audioDelMatch[1]);
  }
  if (url.pathname === '/api/play' && req.method === 'POST') return playApi(req, res);
  if (url.pathname === '/api/convert' && req.method === 'POST') return convertApi(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  // The conversion queue, for the bar widget on this PC only (see ctl.js).
  if (url.pathname === '/api/convert') {
    if (!isAdmin(SECRET, req.headers['x-sang-admin'])) return sendJson(res, 403, { error: 'Not allowed' });
    return sendJson(res, 200, { jobs: converter.list() });
  }

  // The hosted Sang has accounts; this one doesn't (the home page asks).
  if (url.pathname === '/api/me') return sendJson(res, 200, { hosted: false, maxPeople: settings.get().maxPeople, audioUpload: true });
  if (url.pathname === '/api/video') return videoDetailsApi(req, res, url);
  if (url.pathname === '/api/video/audio') return videoAudioListApi(req, res, url);
  if (url.pathname.startsWith('/api/audio/')) return serveUploadedAudio(req, res, url);
  // What a room would load for one film (src, size, version), so a device can
  // download it ahead into Saved. Only PC films and Drive videos can be saved.
  if (url.pathname === '/api/film') {
    const key = String(url.searchParams.get('movie') || '').slice(0, 2048);
    if (!key || key.startsWith('p2p:') || key.startsWith('link:') || ytKey(key)) return sendJson(res, 404, { error: 'That can’t be downloaded' });
    try {
      if (driveKey(key)) await drive.check(driveKey(key));
      const media = mediaFor(key);
      if (!media?.src || !media.size || !media.version) return sendJson(res, 404, { error: 'That can’t be downloaded' });
      return sendJson(res, 200, { media: { src: media.src, size: media.size, version: media.version, type: media.type, prepare: Boolean(media.prepare), title: media.title } });
    } catch (err) {
      return sendJson(res, err instanceof DriveError ? 400 : 404, { error: err instanceof DriveError ? err.message : 'That can’t be downloaded' });
    }
  }
  if (url.pathname === '/api/movies') {
    // A room's films come from the libraries it uses; the home page sees them all.
    let only = null, room = null;
    if (url.searchParams.get('room')) {
      room = rooms.get(url.searchParams.get('room'));
      if (!room) return sendJson(res, 404, { error: 'There’s no room by that name any more' });
      if (!hasAccess(req, room)) return sendJson(res, 403, { error: 'Sign in to the room first' });
      only = room.libraries;
    }
    if (url.searchParams.get('library')) only = [url.searchParams.get('library')];
    const libs = libraries();
    return sendJson(res, 200, {
      dir: tilde(MOVIES_DIR),
      folders: roots().map((r) => ({ id: r.id, name: r.name, where: r.where })),
      libraries: libs.map((l) => ({ id: l.id, name: l.name, sources: l.sources.length })),
      ...(room ? { roomLibraries: room.libraries } : {}),
      canManage: canManage(req),
      movies: await libraryMovies(only),
      recent: shownRecent(),
      progress: Object.fromEntries([
        ...shownRecent().filter((r) => r.duration > 0).map((r) => [r.movie, [r.pos, r.duration]]),
        ...marked.map((key) => [key, [1, 1]]),
      ]),
    });
  }
  if (url.pathname === '/api/libraries') return sendJson(res, 200, librariesView(req));

  if (url.pathname.startsWith('/link/')) return serveLink(req, res, url);

  if (url.pathname.startsWith('/vendor/')) {
    const name = url.pathname.slice(8);
    if (!Object.hasOwn(VENDOR, name)) return notFound(res);
    const body = vendorFile(name);
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'public, max-age=86400' });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }

  // Android's share sheet lands here (see share_target in the manifest). The
  // home page asks which room to play it in.
  if (url.pathname === '/share') {
    const q = new URLSearchParams();
    for (const k of ['title', 'text', 'url']) if (url.searchParams.get(k)) q.set(k, url.searchParams.get(k));
    res.writeHead(303, { Location: '/?' + new URLSearchParams({ share: q.toString() }) });
    return res.end();
  }

  // A film's picture for its card: one frame, made once and kept.
  if (url.pathname.startsWith('/thumb/')) {
    let key;
    try { key = decodeURIComponent(url.pathname.slice('/thumb/'.length)); } catch { return notFound(res); }
    const file = resolveKey(key);
    if (!file || !VIDEO_EXT.has(path.extname(file).toLowerCase())) return notFound(res);
    const jpg = await thumbnail(file);
    if (!jpg) return notFound(res);
    return sendFile(req, res, jpg, 'private, max-age=86400');
  }

  if (url.pathname.startsWith('/media/')) {
    let key;
    try { key = decodeURIComponent(url.pathname.slice('/media/'.length)); } catch { return notFound(res); }
    if (hasDotSegment(key)) return notFound(res);
    const file = resolveKey(key);
    if (!file || !MEDIA_EXT.has(path.extname(file).toLowerCase())) return notFound(res);
    return sendFile(req, res, file, 'private, max-age=0');
  }

  // SPA routes (apps/web/dist) or legacy pages (public/).
  if (IS_SPA && (url.pathname === '/' || url.pathname === '/login' || url.pathname.startsWith('/invite/') || url.pathname === '/library' || url.pathname === '/libraries' || /^\/rooms(\/[a-z0-9-]+)?\/?$/.test(url.pathname) || /^\/playlist\/[a-z0-9-]+\/?$/.test(url.pathname) || /^\/video\/[A-Za-z0-9_~-]+\/?$/.test(url.pathname) || url.pathname === '/saved' || url.pathname === '/solo' || url.pathname === '/admin' || url.pathname === '/admin/storage' || url.pathname === '/settings' || /^\/r\/[a-z0-9-]+\/?$/.test(url.pathname))) {
    return sendFile(req, res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');
  }
  if (url.pathname === '/') return sendFile(req, res, path.join(PUBLIC_DIR, 'home.html'), 'no-cache');
  if (/^\/r\/[a-z0-9-]+\/?$/.test(url.pathname)) return sendFile(req, res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');

  const file = safeJoin(PUBLIC_DIR, url.pathname.slice(1));
  if (!file) return notFound(res);
  return sendFile(req, res, file, 'no-cache');
}

// POST /api/convert {path, keep?}: what the socket's `convert` message does,
// for pages that ask over HTTP. Anyone Sang lets in (the gate) may, as on
// the socket; JSON only, and from Sang's own pages.
async function convertApi(req, res) {
  if (req.headers.origin) {
    let same = false;
    try { same = new URL(req.headers.origin).host === req.headers.host; } catch { same = false; }
    if (!same) return sendJson(res, 403, { error: 'Not allowed' });
  }
  const body = await readJson(req);
  if (body === null) return sendJson(res, 400, { error: 'Expected JSON' });
  const rel = typeof body.path === 'string' ? body.path : '';
  const full = resolveKey(rel);
  if (!full || !fs.existsSync(full) || !VIDEO_EXT.has(path.extname(full).toLowerCase()) || inside(full, SANG_DIR)) {
    return sendJson(res, 404, { error: 'That file is not in the library any more.' });
  }
  const started = converter.start(rel, full, { keep: body.keep === true });
  return sendJson(res, 200, { ok: true, started });
}

// A visitor from the internet without Sang's password: pages get the sign-in
// page, everything else a plain refusal. The icon is free, for that page.
function askSitePassword(req, res, url, why) {
  if (url.pathname === '/icons/icon.svg' && req.method === 'GET') return sendFile(req, res, path.join(PUBLIC_DIR, 'icons', 'icon.svg'), 'no-cache');
  const ask = gate.asksPassword(req);
  if (req.method === 'GET' && (url.pathname === '/' || /^\/r\/[a-z0-9-]+\/?$/.test(url.pathname) || /text\/html/.test(req.headers.accept || ''))) {
    res.writeHead(ask ? 401 : 403, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
    return res.end(ask ? LOGIN_PAGE : CLOSED_PAGE(why));
  }
  return sendJson(res, ask ? 401 : 403, { error: why });
}

async function siteLogin(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
  const body = await readJson(req);
  if (body === null) return sendJson(res, 400, { error: 'Expected JSON' });
  if (typeof body.password !== 'string') return sendJson(res, 400, { error: 'Type the password' });
  if (!gate.locked) return sendJson(res, 200, { ok: true });
  // The try is counted before the password is checked (auth.js).
  const tryIt = limiter.attempt(`${addressKey(clientAddress(req))}|site`);
  if (tryIt.wait > 0) {
    return sendJson(res, 429, { error: `Too many wrong tries: wait ${Math.ceil(tryIt.wait / 1000)} s` }, { 'Retry-After': String(Math.ceil(tryIt.wait / 1000)) });
  }
  let right = false;
  try { right = await gate.check(body.password.slice(0, 200)); } finally { tryIt.done(right); }
  if (!right) return sendJson(res, 403, { error: 'Wrong password' });
  return sendJson(res, 200, { ok: true }, { 'Set-Cookie': gate.cookie(req) });
}

// Set or remove the password: the bar widget on this PC, through ctl.js.
async function siteAdmin(req, res) {
  if (!isAdmin(SECRET, req.headers['x-sang-admin'])) return sendJson(res, 403, { error: 'Not allowed' });
  if (req.method === 'GET') return sendJson(res, 200, { password: gate.locked });
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
  const body = await readJson(req);
  const pw = body?.password;
  if (body === null || !(pw === null || (typeof pw === 'string' && pw.length >= 4 && pw.length <= 200))) {
    return sendJson(res, 400, { error: 'A password is 4 to 200 characters' });
  }
  await gate.set(pw);
  return sendJson(res, 200, { password: gate.locked });
}

// ---------------------------------------------------------------------------
// Rooms. Each one has its own video, clock, chat and people, a plain link
// (/r/<id>) and, if whoever made it wants, a password.
//
// The server owns each room's playback clock. `pos` is the position (seconds)
// at wall-clock time `at`; while the room is running, the current position is
// pos + elapsed × rate. "Running" means someone pressed play, nobody asked to
// hold on, and nobody is still loading.
// ---------------------------------------------------------------------------
const STATE_DIR = path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'watch-party');

// ------------------------------------------------------------ library folders
// Films come from the movies folder (MOVIES_DIR in .env) and any
// other folders added from the Library. A film is named by its path inside
// its folder: plain for the movies folder ("Show/Ep 1.mkv", as always), and
// "@<id>/…" for an added folder. Converted copies all go to SANG_DIR,
// in a folder per library folder, so they can be deleted in one go; SANG_DIR is
// listed too, as "@sang/…", though a copy shows through its original.
const SANG_DIR = path.resolve(expandHome(process.env.SANG_DIR || path.join(HERE, 'converted')));
// The day-to-day switches and the library folders (settings.js): set at the
// PC, never from a page.
const settings = createSettings({ migrateFolders: path.join(STATE_DIR, 'folders.json') });
const folders = () => settings.get().folders;
const tilde = (p) => {
  const home = os.homedir();
  return p === home || p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p;
};
// Every folder films come from, the movies folder first. `copies` is the
// folder in SANG_DIR its converted copies go to.
function roots() {
  const all = [{ id: '', dir: MOVIES_DIR }, ...folders()];
  const seen = new Map();
  for (const r of all) { const b = path.basename(r.dir) || 'Films'; seen.set(b, (seen.get(b) || 0) + 1); }
  return [
    ...all.map((r) => {
      const b = path.basename(r.dir) || 'Films';
      return { ...r, name: path.basename(r.dir) || r.dir, where: tilde(r.dir), copies: path.join(SANG_DIR, seen.get(b) > 1 && r.id ? `${b} (${r.id})` : b) };
    }),
    { id: 'sang', dir: SANG_DIR, name: 'Converted', where: tilde(SANG_DIR), copies: null },
  ];
}
const prefixOf = (r) => (r.id ? `@${r.id}/` : '');
const inside = (full, dir) => full === dir || full.startsWith(dir + path.sep);

// The file a film's name stands for, or null (never outside its folder).
function resolveKey(key) {
  if (typeof key !== 'string' || !key) return null;
  const m = /^@([a-z0-9-]+)\/(.+)$/.exec(key);
  const root = m ? roots().find((r) => r.id === m[1]) : roots()[0];
  if (!root) return null;
  let full;
  try { full = safeJoin(root.dir, encodeURIComponent(m ? m[2] : key)); } catch { return null; }
  return full && full !== root.dir ? full : null;
}
// The name the library gives a file: from the deepest folder holding it.
function keyOf(full) {
  const root = roots().filter((r) => inside(full, r.dir)).sort((a, b) => b.dir.length - a.dir.length)[0];
  return root ? prefixOf(root) + path.relative(root.dir, full).split(path.sep).join('/') : null;
}
// Where a file's converted copy goes: SANG_DIR/<its folder's name>/<same path>.mp4.
function copyFor(full) {
  const root = roots().filter((r) => r.copies && inside(full, r.dir)).sort((a, b) => b.dir.length - a.dir.length)[0];
  const rel = root ? path.relative(root.dir, full) : path.basename(full);
  const ext = path.extname(rel);
  return path.join(root ? root.copies : SANG_DIR, rel.slice(0, rel.length - ext.length) + '.mp4');
}
// A folder can join the library unless it overlaps one already in it (or
// SANG_DIR), or is the whole disk or the home folder.
function folderProblem(dir) {
  if (!dir || dir === path.parse(dir).root || dir === os.homedir()) return 'Pick a folder inside your home folder or a disk, not all of it';
  // System and hidden folders (~/.ssh, ~/.config, ~/.gnupg, etc.) never hold films.
  if (/^\/(etc|proc|sys|dev|usr|boot|bin|sbin|lib|lib64|var|root|srv|opt)(\/|$)/.test(dir)) return 'That’s a system folder; pick one with films in it';
  if (dir.split(path.sep).some((s) => s.startsWith('.'))) return 'Hidden folders can’t be added to the library';
  let st;
  try { st = fs.statSync(dir); } catch { return 'That folder isn’t there'; }
  if (!st.isDirectory()) return 'That isn’t a folder';
  for (const r of roots()) {
    if (inside(dir, r.dir)) return `That’s already in the library, inside ${r.where}`;
    if (inside(r.dir, dir)) return `That folder holds ${r.where}, which is already in the library`;
  }
  return null;
}
// Adds a PC folder to the ones films may come from; returns its id, or
// throws with what's wrong. Only from the PC itself (or its admin API).
function addFolder(input, { reuse = false } = {}) {
  if (typeof input !== 'string' || !path.isAbsolute(expandHome(input.trim()))) throw new Error('Give the folder’s full path');
  const dir = path.resolve(expandHome(input.trim()));
  const known = roots().find((r) => r.dir === dir && r.id !== 'sang');
  if (known && reuse) return known.id;
  const problem = folderProblem(dir);
  if (problem) throw new Error(problem);
  const list = folders();
  const base = (path.basename(dir).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)) || 'folder';
  let id = base, n = 2;
  while (id === 'sang' || list.some((f) => f.id === id)) id = `${base}-${n++}`;
  settings.setFolders([...list, { id, dir }]);
  return id;
}

// ------------------------------------------------------------ libraries
// The page calls these playlists. One either follows a single source (a PC
// folder, a shared Drive folder or a YouTube playlist) and shows what's in it,
// or is someone's own list of videos (`followed` in settings.js tells which).
// Rooms pick the libraries they use. The first time, each PC folder becomes a
// library of its own.
function newLibraryId(name, list) {
  const base = slug(String(name)) || 'library';
  let id = base, n = 2;
  while (list.some((l) => l.id === id)) id = `${base}-${n++}`;
  return id;
}
function libraries() {
  let list = settings.get().libraries;
  if (!list) {
    list = [];
    for (const r of roots().filter((x) => x.id !== 'sang')) {
      list.push({ id: newLibraryId(r.id ? r.name : 'films', list), name: r.id ? r.name : 'Films', sources: [{ folder: r.id }], hidden: [] });
    }
    list = settings.setLibraries(list);
  }
  return list;
}
// Who may make, change and delete libraries, and choose a room's: anyone
// but visitors from the internet. A new PC folder needs the PC itself.
const canManage = (req) => visitorKind(req) !== 'internet';

// The PC folder a film's name belongs to ('' for the movies folder). A
// converted copy in SANG_DIR belongs to its original's folder.
function rootIdOf(key) {
  const m = /^@([a-z0-9-]+)\/(.*)$/.exec(key);
  if (!m) return '';
  if (m[1] !== 'sang') return m[1];
  const sub = m[2].split('/')[0];
  const r = roots().find((x) => x.copies && path.basename(x.copies) === sub);
  return r ? r.id : 'sang';
}
// A film's path inside its folder, without the folder's mark.
function innerPath(key) {
  const m = /^@([a-z0-9-]+)\/(.*)$/.exec(key);
  if (!m) return key;
  return m[1] === 'sang' ? m[2].split('/').slice(1).join('/') : m[2];
}
const sourceName = (src) => (src.drive ? drive.folder(src.drive)?.name || 'Drive folder' : src.ytList ? youtube.playlist(src.ytList)?.name || 'YouTube playlist' : roots().find((r) => r.id === src.folder)?.name || 'Missing folder');

// Every film in the libraries asked for (all when null), each with `in`:
// [{ lib, rel, hidden, col?, colName?, item? }], where it sits in each
// library. `col` groups the films of one source; `n` is a video's place in a
// YouTube playlist.
async function libraryMovies(only) {
  const libs = libraries().filter((l) => !only || only.includes(l.id));
  const out = [];
  for (const m of await listMovies()) {
    const root = rootIdOf(m.path);
    const where = [];
    for (const l of libs) {
      const film = l.sources.find((x) => x.film === m.path);
      if (film) where.push({ lib: l.id, rel: film.title, hidden: l.hidden.includes(m.path), item: sourceKey(film) });
      const src = l.sources.find((x) => x.folder === root);
      if (!src) continue;
      where.push({ lib: l.id, rel: innerPath(m.path), hidden: l.hidden.includes(m.path), col: `folder:${root}`, colName: sourceName(src) });
    }
    if (where.length) out.push({ ...m, in: where });
  }
  // Shared Drive folders: as last listed (a stale list is listed again in the background).
  const byId = new Map();
  const push = (key, film, where, l) => {
    if (!byId.has(key)) byId.set(key, { ...film, in: [] });
    byId.get(key).in.push({ ...where, lib: l.id, hidden: l.hidden.includes(key) });
  };
  for (const l of libs) {
    for (const src of l.sources) {
      if (src.drive) {
        const f = drive.folder(src.drive);
        if (!f || Date.now() - f.at > 30 * 60_000) drive.listFolder(src.drive).then(() => broadcastAll({ type: 'library' })).catch(() => {});
        for (const x of f?.files || []) {
          const ext = path.extname(x.name);
          push(`drive:${x.id}`, { path: `drive:${x.id}`, name: path.basename(x.name, ext), drive: true, playable: DRIVE_PLAYABLE.test(x.name), duration: x.duration || 0, size: x.size, thumb: driveThumb(x.id) },
            { rel: x.rel, col: `drive:${src.drive}`, colName: f.name }, l);
        }
      } else if (src.ytList) {
        const p = youtube.playlist(src.ytList);
        if (!p || Date.now() - p.at > 30 * 60_000) youtube.listPlaylist(src.ytList).then(() => broadcastAll({ type: 'library' })).catch(() => {});
        (p?.videos || []).forEach((v, n) => push(`yt:${v.id}`, { path: `yt:${v.id}`, name: v.title, yt: true, playable: true, thumb: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg` },
          { rel: `${String(n + 1).padStart(4, '0')} ${v.title.replaceAll('/', ' ')}`, col: `ytlist:${src.ytList}`, colName: p.name, n }, l));
      } else if (src.driveFile) {
        push(`drive:${src.driveFile}`, { path: `drive:${src.driveFile}`, name: src.title, drive: true, playable: true, thumb: driveThumb(src.driveFile) }, { rel: src.title, item: sourceKey(src) }, l);
      } else if (src.yt) {
        push(`yt:${src.yt}`, { path: `yt:${src.yt}`, name: src.title, yt: true, playable: true, thumb: `https://i.ytimg.com/vi/${src.yt}/mqdefault.jpg` }, { rel: src.title, item: sourceKey(src) }, l);
      } else if (src.url) {
        push(`url:${src.url}`, { path: `url:${src.url}`, name: src.title, link: src.url, playable: true, thumb: null }, { rel: src.title, item: sourceKey(src) }, l);
      }
    }
  }
  return [...out, ...byId.values()];
}

// Is this the name of a film in one of the folders Sang knows?
function isFilm(key) {
  const file = hasDotSegment(key) ? null : resolveKey(key);
  return Boolean(file && VIDEO_EXT.has(path.extname(file).toLowerCase()) && !inside(file, SANG_DIR) && fs.existsSync(file));
}

// How a page sees one item of a library.
function sourceView(src) {
  const key = sourceKey(src);
  if (src.drive) {
    const f = drive.folder(src.drive);
    return { key, type: 'drive', id: src.drive, name: f?.name || 'Drive folder', count: f?.files.length ?? null, at: f?.at || null, url: `https://drive.google.com/drive/folders/${src.drive}` };
  }
  if (src.ytList) {
    const p = youtube.playlist(src.ytList);
    return { key, type: 'ytPlaylist', id: src.ytList, name: p?.name || 'YouTube playlist', count: p?.videos.length ?? null, at: p?.at || null, ...(p?.partial ? { partial: p.partial } : {}), url: `https://www.youtube.com/playlist?list=${src.ytList}` };
  }
  if (src.film) return { key, type: 'film', id: src.film, name: src.title, thumb: `/thumb/${encodeURIComponent(src.film)}`, missing: !isFilm(src.film) };
  if (src.driveFile) return { key, type: 'driveFile', id: src.driveFile, name: src.title, url: `https://drive.google.com/file/d/${src.driveFile}/view`, thumb: driveThumb(src.driveFile) };
  if (src.yt) return { key, type: 'youtube', id: src.yt, name: src.title, url: `https://www.youtube.com/watch?v=${src.yt}`, thumb: `https://i.ytimg.com/vi/${src.yt}/mqdefault.jpg` };
  if (src.url) return { key, type: 'link', id: src.url, name: src.title, url: src.url };
  const r = roots().find((x) => x.id === src.folder);
  return { key, type: 'folder', id: src.folder, name: r?.name || 'Missing folder', where: r?.where || '', missing: !r };
}

function librariesView(req) {
  // Libraries here belong to the PC, and whoever may manage them may also
  // delete them: `mine` tells the page so (the hosted Sang sets it per owner).
  const mine = canManage(req);
  return {
    canManage: mine,
    onPC: visitorKind(req) === 'pc',
    driveKey: drive.hasKey(),
    folders: roots().filter((r) => r.id !== 'sang').map((r) => ({ id: r.id, name: r.name, where: r.where })),
    libraries: libraries().map((l) => {
      const items = l.sources.map(sourceView);
      return { id: l.id, name: l.name, hidden: l.hidden, mine, items, sources: items };
    }),
    // This Sang has no accounts, so each device keeps its own media.
    media: [],
  };
}

// A pasted link as an item, checked against Drive or YouTube so a wrong link
// is said at once. Plain links are checked when they're played.
async function linkSource(text, customTitle = '') {
  const found = parseMediaLink(text);
  if (!found) throw new Error('Paste a Google Drive, YouTube or video link');
  const custom = String(customTitle ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (found.kind === 'zip') throw new Error('Zip links work on the hosted Sang');
  try {
    if (found.kind === 'drive_folder') { await drive.listFolder(found.ref); return { drive: found.ref }; }
    if (found.kind === 'youtube_playlist') { await youtube.listPlaylist(found.ref); return { ytList: found.ref }; }
    if (found.kind === 'drive_file') return cleanSource({ driveFile: found.ref, title: custom || (await drive.check(found.ref)).replace(/\.[a-z0-9]{2,4}$/i, '') });
    if (found.kind === 'youtube') return cleanSource({ yt: found.ref, title: custom || await youtube.check(found.ref) });
  } catch (err) {
    throw new Error(err instanceof DriveError || err instanceof YouTubeError ? err.message : 'Couldn’t open that link');
  }
  return cleanSource({ url: found.ref, title: custom || linkTitle(found.ref) });
}

// Sources as a page sends them: { folder: id }, { path: "/abs" } (on the PC
// only), { drive: "<folder link or id>" }, { film: "<its name>", title? } (a film
// in a folder Sang knows), { link, title? } (any link) or { playlist: id }
// (everything in another playlist). Each answers a list. With `known` a link that
// comes with a title isn't looked up: it's from something already open here, like
// a room's queue.
async function readSource(req, s, known = false) {
  if (typeof s?.folder === 'string') {
    if (!roots().some((r) => r.id === s.folder && r.id !== 'sang')) throw new Error('That PC folder isn’t one Sang knows');
    return [{ folder: s.folder }];
  }
  if (typeof s?.path === 'string') {
    if (visitorKind(req) !== 'pc') throw new Error('A new PC folder is added on the PC itself (or with its Omarchy plugin)');
    return [{ folder: addFolder(s.path, { reuse: true }) }];
  }
  if (typeof s?.drive === 'string') {
    const id = parseDriveFolder(s.drive)?.id || (/^[\w-]{20,}$/.test(s.drive.trim()) ? s.drive.trim() : null);
    if (!id) throw new Error('That isn’t a Google Drive folder link (it looks like drive.google.com/drive/folders/…)');
    try { await drive.listFolder(id); } catch (err) { throw new Error(err instanceof DriveError ? err.message : 'Couldn’t open that Drive folder'); }
    return [{ drive: id }];
  }
  if (typeof s?.film === 'string') {
    if (!isFilm(s.film)) throw new Error('That film isn’t in the library any more');
    return [cleanSource({ film: s.film, title: text(s.title) || path.basename(s.film, path.extname(s.film)) })];
  }
  if (typeof s?.playlist === 'string') {
    const lib = libraries().find((l) => l.id === s.playlist);
    if (!lib) throw new Error('There’s no playlist by that name any more');
    return videosIn(lib);
  }
  if (typeof s?.link === 'string') {
    const title = known ? text(s.title).trim() : '';
    const found = title ? parseMediaLink(s.link) : null;
    if (found?.kind === 'youtube') return [cleanSource({ yt: found.ref, title })];
    if (found?.kind === 'link') return [cleanSource({ url: found.ref, title })].filter(Boolean);
    if (found?.kind === 'drive_file' && drive.known(found.ref)) return [cleanSource({ driveFile: found.ref, title })];
    return [await linkSource(s.link, s.title)];
  }
  throw new Error('Each item is a PC folder or a link');
}
const ALONE = 'A folder or a YouTube playlist is a playlist of its own: add it without choosing a playlist';
const TOO_MANY = `A playlist holds up to ${MAX_ITEMS} videos`;
async function readSources(req, list, known = false) {
  if (!Array.isArray(list) || list.length > MAX_ITEMS) throw new Error(TOO_MANY);
  const out = [];
  for (const s of list) out.push(...await readSource(req, s, known));
  return out;
}
// A playlist's videos in order, its source opened out, without the hidden ones.
async function videosIn(l) {
  const out = [];
  const byRel = (a, b) => a.rel.localeCompare(b.rel, 'en', { numeric: true });
  for (const src of l.sources) {
    if (src.drive) {
      const f = await drive.listFolder(src.drive);
      out.push(...[...f.files].sort(byRel).map((x) => ({ driveFile: x.id, title: path.basename(x.name, path.extname(x.name)) })));
    } else if (src.ytList) {
      out.push(...(await youtube.listPlaylist(src.ytList)).videos.map((v) => ({ yt: v.id, title: v.title })));
    } else if (src.folder !== undefined) {
      const films = (await listMovies()).filter((m) => rootIdOf(m.path) === src.folder && isFilm(m.path));
      out.push(...films.map((m) => ({ film: m.path, title: m.name, rel: innerPath(m.path) })).sort(byRel));
    } else out.push(src);
  }
  const nameOf = (x) => x.film || (x.yt ? `yt:${x.yt}` : x.driveFile ? `drive:${x.driveFile}` : `url:${x.url}`);
  return out.filter((x) => !l.hidden.includes(nameOf(x))).map(cleanSource).filter(Boolean);
}
// What a playlist holds with these added: each once, as many as fit.
function withVideos(have, more) {
  const keys = new Set(have.map(sourceKey));
  const fresh = more.filter((x) => !keys.has(sourceKey(x)) && keys.add(sourceKey(x)));
  const fits = fresh.slice(0, Math.max(0, MAX_ITEMS - have.length));
  return { sources: [...have, ...fits], added: fits.length, left: fresh.length - fits.length };
}

//   POST /api/libraries                 { name?, sources?, add?, videos? }  make one
//   POST /api/libraries/<id>            { name?, sources?, add?, videos?, remove?, move?, rename?, hide?, show? }
//   POST /api/libraries/<id>/refresh    list its source again
//   POST /api/libraries/<id>/delete     (the films stay where they are)
// `add` is one entry, `sources` and `videos` lists of them (see readSource). An
// answer that added some says how many, and how many didn't fit (`added`,
// `left`). A playlist that follows a source refuses all of these but name, hide
// and show.
async function librariesApi(req, res, url) {
  if (!canManage(req)) return sendJson(res, 403, { error: 'Playlists are managed from the PC’s own devices' });
  const [, , id, action, extra] = url.pathname.split('/').filter(Boolean);
  if (extra !== undefined) return notFound(res);
  const body = await readJson(req, 1_048_576);
  if (body === null) return sendJson(res, 400, { error: 'Expected JSON' });
  const list = libraries();
  const done = (status = 200, extra = {}) => { broadcastAll({ type: 'library' }); return sendJson(res, status, { ...librariesView(req), ...extra }); };

  if (!id) {
    if (list.length >= 50) return sendJson(res, 400, { error: 'That’s a lot of playlists: delete one first' });
    let made;
    try {
      made = withVideos([], [...await readSources(req, [...(body.sources ?? []), ...(body.add ? [body.add] : [])]), ...await readSources(req, body.videos ?? [], true)]);
      if (made.sources.length > 1 && made.sources.some(isFolderSource)) throw new Error(ALONE);
    } catch (err) { return sendJson(res, 400, { error: err.message }); }
    const source = followed(made);
    const had = source && source.folder === undefined && list.find((l) => followed(l) && sourceKey(followed(l)) === sourceKey(source));
    if (had) return sendJson(res, 400, { error: `You already have that, as “${had.name}”` });
    const name = (text(body.name).trim() || (source ? sourceName(source) : '')).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return sendJson(res, 400, { error: 'Give the playlist a name' });
    const lib = { id: newLibraryId(name, libraries()), name, sources: made.sources, hidden: [] };
    settings.setLibraries([...libraries(), lib]);
    return done(201, { made: lib.id, added: made.added, left: made.left });
  }
  const lib = list.find((l) => l.id === id);
  if (!lib) return sendJson(res, 404, { error: 'There’s no playlist by that name any more' });

  if (action === 'delete') {
    settings.setLibraries(list.filter((l) => l.id !== id));
    for (const room of rooms.values()) {
      if (room.libraries?.includes(id)) { room.libraries = room.libraries.filter((l) => l !== id); if (!room.libraries.length) room.libraries = null; }
    }
    saveRooms();
    return done();
  }
  if (action === 'refresh') {
    const errors = [];
    for (const src of lib.sources.filter((x) => x.drive || x.ytList)) {
      try { await (src.drive ? drive.listFolder(src.drive, { force: true }) : youtube.listPlaylist(src.ytList, { force: true })); } catch (err) { errors.push(err.message); }
    }
    if (errors.length) return sendJson(res, 502, { error: errors[0] });
    return done();
  }
  if (action) return notFound(res);

  const next = { ...lib };
  if (body.name !== undefined) {
    next.name = text(body.name).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!next.name) return sendJson(res, 400, { error: 'Give the playlist a name' });
  }
  const source = followed(lib);
  if (source && (body.sources !== undefined || body.add || body.videos || body.remove !== undefined || body.move)) {
    const there = source.drive ? 'its Drive folder' : source.ytList ? 'the YouTube playlist' : 'its PC folder';
    return sendJson(res, 400, { error: `This playlist shows what’s in ${there}, so change it there. To make a list of your own, save its videos to one of your playlists` });
  }
  let counts = {};
  if (body.sources !== undefined || body.add || body.videos) {
    let more;
    try {
      more = [...await readSources(req, [...(body.sources ?? []), ...(body.add ? [body.add] : [])]), ...await readSources(req, body.videos ?? [], true)];
      if (more.some(isFolderSource)) throw new Error(ALONE);
    } catch (err) { return sendJson(res, 400, { error: err.message }); }
    const { sources, added, left } = withVideos(body.sources !== undefined ? [] : next.sources, more);
    if (!added && left) return sendJson(res, 400, { error: TOO_MANY });
    if (!added && more.length) return sendJson(res, 400, { error: more.length > 1 ? 'Those are all in this playlist already' : 'That’s already in this playlist' });
    next.sources = sources;
    counts = { added, left };
  }
  if (body.remove !== undefined) next.sources = next.sources.filter((x) => ![].concat(body.remove).includes(sourceKey(x)));
  // One video's own name: { media: its key, title }. A film on the PC goes by its file's.
  if (body.rename) {
    const title = text(body.rename.title).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!title) return sendJson(res, 400, { error: 'Give the video a name' });
    next.sources = next.sources.map((x) => (sourceKey(x) === body.rename.media && !isFolderSource(x) && !x.film ? { ...x, title } : x));
  }
  if (body.move && typeof body.move.media === 'string' && Number.isInteger(body.move.to)) {
    const moving = next.sources.find((x) => sourceKey(x) === body.move.media);
    if (moving) {
      const rest = next.sources.filter((x) => x !== moving);
      rest.splice(Math.max(0, Math.min(rest.length, body.move.to)), 0, moving);
      next.sources = rest;
    }
  }
  // hide and show: one film's name, or a list (a whole show).
  const names = (v) => [].concat(v ?? []).filter((h) => typeof h === 'string').slice(0, 500);
  if (body.hide !== undefined) next.hidden = [...new Set([...next.hidden, ...names(body.hide)])];
  if (body.show !== undefined) next.hidden = next.hidden.filter((h) => !names(body.show).includes(h));
  settings.setLibraries(libraries().map((l) => (l.id === id ? next : l)));
  return done(200, counts);
}

// Thumbnails: a frame a tenth of the way in (at most five minutes), 480 px
// wide, in the state folder, named after the file and its size and date so a
// replaced file gets a new one. Two ffmpegs at a time, at most.
const THUMB_DIR = path.join(STATE_DIR, 'thumbs');
const thumbsMaking = new Map();
let thumbsRunning = 0;
const thumbQueue = [];
function thumbnail(file) {
  let st;
  try { st = fs.statSync(file); } catch { return Promise.resolve(null); }
  const name = crypto.createHash('sha1').update(`${file}:${st.size}:${st.mtimeMs}`).digest('hex') + '.jpg';
  const out = path.join(THUMB_DIR, name);
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (thumbsMaking.has(out)) return thumbsMaking.get(out);
  const job = new Promise((resolve) => {
    const go = async () => {
      thumbsRunning++;
      const info = await converter.probeFile(file).catch(() => null);
      const at = Math.min(300, Math.max(1, (info?.duration || 10) * 0.1));
      fs.mkdirSync(THUMB_DIR, { recursive: true });
      execFile('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', out + '.tmp.jpg'], { timeout: 20_000 }, (err) => {
        thumbsRunning--;
        if (!err) { try { fs.renameSync(out + '.tmp.jpg', out); } catch { /* raced: fine */ } }
        thumbsMaking.delete(out);
        resolve(err ? null : out);
        thumbQueue.shift()?.();
      });
    };
    if (thumbsRunning < 2) go(); else thumbQueue.push(go);
  });
  thumbsMaking.set(out, job);
  return job;
}

const ROOMS_FILE = path.join(STATE_DIR, 'rooms.json');
const youtube = createYouTube(STATE_DIR, { key: () => (process.env.SANG_YOUTUBE_KEY || '').trim() || drive.key(), referer: () => process.env.SANG_DRIVE_REFERER || `http://localhost:${PORT}/` });
const ytKey = (key) => (/^yt:[\w-]{11}$/.test(key || '') ? key.slice(3) : null);
// Drive checks go out with a Referer the API key accepts (SANG_DRIVE_REFERER,
// or this server on localhost), just as a viewer's browser sends one.
const drive = createDrive(STATE_DIR, { referer: () => process.env.SANG_DRIVE_REFERER || `http://localhost:${PORT}/` });
const driveKey = (key) => (/^drive:[\w-]{20,}$/.test(key || '') ? key.slice(6) : null);
// Played from somewhere other than the movies folder, but worth resuming.
const remoteTitle = (key) => (ytKey(key) ? youtube.title(ytKey(key)) : driveKey(key) ? drive.title(driveKey(key)) : null);
const SECRET = loadSecret(STATE_DIR);
const gate = createGate({ stateDir: STATE_DIR, secret: SECRET, settings: () => settings.get() });
const limiter = createLimiter();
setInterval(() => limiter.sweep(), 10 * 60_000).unref();

const rooms = new Map();            // id -> room
let nextId = 1;
// A new room's password version starts at a random number, not 1: the
// version is signed into its cookies (auth.js), so a cookie for a deleted
// room never opens a new room made later under the same name.
const newVersion = () => crypto.randomInt(1e9, 2 ** 47);

function saveRooms() {
  const list = [...rooms.values()].map(({ id, name, pass, version, created, libraries: libs, maxPeople, rules }) => ({ id, name, pass, version, created, libraries: libs ?? null, maxPeople: maxPeople ?? null, rules: readRules(rules) }));
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const tmp = ROOMS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, ROOMS_FILE);
}

try {
  for (const r of JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'))) {
    if (r && /^[a-z0-9-]{1,40}$/.test(r.id) && typeof r.name === 'string') {
      rooms.set(r.id, makeRoom({ ...r, libraries: Array.isArray(r.libraries) ? r.libraries.filter((l) => LIBRARY_ID.test(l)) : null, maxPeople: Number.isInteger(r.maxPeople) && r.maxPeople >= 2 ? r.maxPeople : null, rules: readRules(r.rules) }));
    }
  }
} catch { /* first run */ }
// The first time, start with one open room so the old single-room setup carries on.
if (!fs.existsSync(ROOMS_FILE)) {
  rooms.set('movie-night', makeRoom({ id: 'movie-night', name: 'Movie night', version: newVersion() }));
  saveRooms();
}

const slug = (name) => name.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
function newRoomId(name) {
  const base = slug(name) || 'room';
  let id = base, n = 2;
  while (rooms.has(id)) id = `${base}-${n++}`;
  return id;
}

const PING_MS = Number(process.env.SANG_PING_MS) || 5_000;
const timing = { ...TIMING, dropPauseMs: Number(process.env.SANG_DROP_PAUSE_MS) || TIMING.dropPauseMs };

// May this request see the room? Open rooms: yes. Others need the cookie.
const hasAccess = (req, room) => !room.pass || verifyRoom(SECRET, room.id, room.version, parseCookies(req.headers.cookie)[cookieName(room.id)]);
const accessCookie = (req, room) => setCookie(req, cookieName(room.id), signRoom(SECRET, room.id, room.version), COOKIE_DAYS * 86400);
const clearCookie = (req, room) => setCookie(req, cookieName(room.id), '', 0);

// Recently played files and where you stopped, kept across restarts.
const RECENT_FILE = path.join(STATE_DIR, 'recent.json');
let recent = [];
try { recent = JSON.parse(fs.readFileSync(RECENT_FILE, 'utf8')).filter((r) => r && typeof r.movie === 'string'); } catch { recent = []; }
let recentTimer = null;
function saveRecent() {
  clearTimeout(recentTimer);
  recentTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(RECENT_FILE), { recursive: true });
    fs.writeFile(RECENT_FILE, JSON.stringify(recent), () => {});
  }, 2000);
}
// Videos marked as watched by hand, until they're played again.
const MARKED_FILE = path.join(STATE_DIR, 'watched.json');
let marked = [];
try { marked = JSON.parse(fs.readFileSync(MARKED_FILE, 'utf8')).filter((k) => typeof k === 'string'); } catch { marked = []; }
function saveMarked() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(MARKED_FILE + '.tmp', JSON.stringify(marked), { mode: 0o600 });
  fs.renameSync(MARKED_FILE + '.tmp', MARKED_FILE);
}

// Uploaded separate audio tracks stored strictly under STATE_DIR/audio/.
const AUDIO_DIR = path.join(STATE_DIR, 'audio');
const AUDIO_INDEX_FILE = path.join(STATE_DIR, 'audio-tracks.json');
let audioIndex = {};
try { audioIndex = JSON.parse(fs.readFileSync(AUDIO_INDEX_FILE, 'utf8')) || {}; } catch { audioIndex = {}; }
if (!audioIndex || typeof audioIndex !== 'object' || Array.isArray(audioIndex)) audioIndex = {};

function saveAudioIndex() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const tmp = `${AUDIO_INDEX_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(audioIndex), { mode: 0o600 });
  fs.renameSync(tmp, AUDIO_INDEX_FILE);
}

function safeHeaderDecode(val) {
  try { return decodeURIComponent(val); } catch { return String(val || ''); }
}

function sameOriginPc(req) {
  if (!req.headers.origin) return true;
  try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
}

function uploadedAudioFor(videoKey, { canDelete = false } = {}) {
  const list = Array.isArray(audioIndex[videoKey]) ? audioIndex[videoKey] : [];
  const out = [];
  for (const t of list) {
    if (!t || !AUDIO_TRACK_ID.test(t.id || '') || typeof t.file !== 'string') continue;
    const full = safeJoin(AUDIO_DIR, t.file);
    if (!full || !fs.existsSync(full)) continue;
    out.push({
      id: t.id,
      label: t.label,
      src: `/api/audio/${t.id}`,
      size: Number(t.size) || 0,
      contentType: t.contentType,
      source: 'uploaded',
      canDelete: Boolean(canDelete),
      createdAt: Number(t.createdAt) || 0,
    });
  }
  return out;
}

function mergeAudioTracks(base, uploaded) {
  if (!uploaded.length) return base;
  return [...base, ...uploaded.map(({ label, src }) => ({ label, src }))];
}

// Resolve a k~base64url video parameter on PC Sang. Refuses dot segments,
// non-video files, and anything outside Sang's library folders.
async function resolveVideoKeyPC(param) {
  const decoded = decodeVideoKey(param);
  if (!decoded || decoded.includes('\0')) return null;
  if (/^yt:[\w-]{11}$/.test(decoded)) {
    return { key: decoded, type: 'youtube', id: decoded.slice(3) };
  }
  if (/^drive:[\w-]{20,}$/.test(decoded)) {
    return { key: decoded, type: 'driveFile', id: decoded.slice(6) };
  }
  const urlMatch = /^url:(https?:\/\/.+)$/s.exec(decoded);
  if (urlMatch && urlMatch[1].length <= 2000) {
    try {
      const u = new URL(urlMatch[1]);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return { key: decoded, type: 'link', url: urlMatch[1] };
      }
    } catch { return null; }
  }
  if (hasDotSegment(decoded)) return null;
  const full = resolveKey(decoded);
  if (full && VIDEO_EXT.has(path.extname(full).toLowerCase()) && fs.existsSync(full)) {
    if (!inside(full, SANG_DIR)) return { key: decoded, type: 'film', full };
    const movies = await listMovies();
    const orig = movies.find((m) => m.convertedTo === decoded);
    if (orig) {
      const origFull = resolveKey(orig.path);
      if (origFull && VIDEO_EXT.has(path.extname(origFull).toLowerCase()) && fs.existsSync(origFull)) {
        return { key: orig.path, type: 'film', full: origFull };
      }
    }
    return null;
  }
  return null;
}

function nudgeVideoRooms(videoKey) {
  const origFull = !/^(yt|drive|url):/.test(videoKey) ? resolveKey(videoKey) : null;
  const copyKey = origFull ? keyOf(copyFor(origFull)) : null;
  for (const room of rooms.values()) {
    if (!room.movie) continue;
    let matches = room.movie === videoKey || (copyKey && room.movie === copyKey);
    if (!matches && room.movie.startsWith('link:') && videoKey.startsWith('url:')) {
      const link = getLink(room.movie.slice(5));
      if (link?.url === videoKey.slice(4)) matches = true;
    }
    if (matches) broadcastState(room);
  }
}

function audioTracksForPcItem(resolved, { canDelete = false } = {}) {
  const out = [];
  if (resolved.type === 'film' && resolved.full) {
    const side = sidecars(resolved.full);
    side.audio.forEach((t, i) => {
      const dir = path.posix.dirname(resolved.key);
      const rel = dir === '.' ? t.file : `${dir}/${t.file}`;
      const enc = '/media/' + rel.split('/').map(encodeURIComponent).join('/');
      out.push({
        id: `sidecar-${i}`,
        label: t.label,
        src: enc,
        source: 'sidecar',
        canDelete: false,
      });
    });
  }
  out.push(...uploadedAudioFor(resolved.key, { canDelete }));
  return out;
}

async function videoDetailsApi(req, res, url) {
  const idParam = String(url.searchParams.get('id') || '');
  if (!idParam) return sendJson(res, 400, { error: 'Which video?' });
  const resolved = await resolveVideoKeyPC(idParam);
  if (!resolved) return sendJson(res, 404, { error: 'That video isn’t there any more' });

  const libs = libraries();
  const movies = await libraryMovies(null);
  const movieEntry = movies.find((m) => m.path === resolved.key);
  const lists = new Set();
  for (const w of movieEntry?.in || []) if (w.lib) lists.add(w.lib);
  let customName = null;
  for (const l of libs) {
    for (const src of l.sources) {
      if (resolved.type === 'youtube' && src.yt === resolved.id) { lists.add(l.id); customName ||= src.title; }
      else if (resolved.type === 'driveFile' && src.driveFile === resolved.id) { lists.add(l.id); customName ||= src.title; }
      else if (resolved.type === 'link' && src.url === resolved.url) { lists.add(l.id); customName ||= src.title; }
      else if (resolved.type === 'film' && src.film === resolved.key) { lists.add(l.id); customName ||= src.title; }
    }
  }

  let name = customName || movieEntry?.name || 'Video';
  let urlView;
  let thumb = null;
  if (resolved.type === 'youtube') {
    if (!customName) name = youtube.title(resolved.id);
    urlView = `https://www.youtube.com/watch?v=${resolved.id}`;
    thumb = `https://i.ytimg.com/vi/${resolved.id}/mqdefault.jpg`;
  } else if (resolved.type === 'driveFile') {
    if (!customName) name = drive.title(resolved.id);
    urlView = `https://drive.google.com/file/d/${resolved.id}/view`;
    thumb = driveThumb(resolved.id);
  } else if (resolved.type === 'link') {
    if (!customName) name = linkTitle(resolved.url);
    urlView = resolved.url;
  } else {
    name = path.basename(resolved.key, path.extname(resolved.key));
    thumb = `/thumb/${encodeURIComponent(resolved.key)}`;
  }

  const recentEntry = shownRecent().find((r) => r.movie === resolved.key);
  const isMarked = marked.includes(resolved.key);
  const duration = Number(movieEntry?.duration || recentEntry?.duration) || 0;
  const pos = Number(recentEntry?.pos) || 0;
  const watched = isMarked || (duration > 0 && pos / duration >= 0.9);
  const manageable = canManage(req);

  return sendJson(res, 200, {
    id: idParam,
    key: resolved.key,
    type: resolved.type,
    name,
    ...(urlView ? { url: urlView } : {}),
    thumb,
    owned: manageable,
    canRename: manageable && resolved.type !== 'film',
    canManageAudio: manageable,
    audioStorage: true,
    lists: [...lists],
    inPlaylist: lists.size > 0,
    watched,
    pos,
    duration,
    copiesEnabled: false,
    ...(resolved.type === 'film'
      ? {
          playable: movieEntry?.playable ?? true,
          convertedTo: movieEntry?.convertedTo ?? null,
          convertJob: movieEntry?.job ?? null,
          missing: false,
        }
      : {}),
    audioTracks: audioTracksForPcItem(resolved, { canDelete: manageable }),
  });
}

async function videoAudioListApi(req, res, url) {
  const idParam = String(url.searchParams.get('id') || '');
  const resolved = await resolveVideoKeyPC(idParam);
  if (!resolved) return sendJson(res, 404, { error: 'That video isn’t there any more' });
  return sendJson(res, 200, {
    audioTracks: audioTracksForPcItem(resolved, { canDelete: canManage(req) }),
    audioStorage: true,
  });
}

async function uploadVideoAudio(req, res, url) {
  if (!canManage(req)) return sendJson(res, 403, { error: 'Audio tracks are managed from the PC’s own devices' });
  if (!sameOriginPc(req)) return sendJson(res, 403, { error: 'Not allowed' });
  const idParam = String(url.searchParams.get('id') || '');
  const resolved = await resolveVideoKeyPC(idParam);
  if (!resolved) return sendJson(res, 404, { error: 'That video isn’t there any more' });
  const existing = uploadedAudioFor(resolved.key);
  if (existing.length >= MAX_AUDIO_TRACKS) {
    return sendJson(res, 400, { error: `A video can have up to ${MAX_AUDIO_TRACKS} uploaded audio tracks` });
  }
  const filename = url.searchParams.get('name') || safeHeaderDecode(req.headers['x-sang-filename'] || '');
  const rawLabel = url.searchParams.get('label') || safeHeaderDecode(req.headers['x-audio-label'] || '');
  const format = resolveAudioFormat(filename, req.headers['content-type'] || '');
  if (!format) {
    return sendJson(res, 400, { error: 'Upload an .m4a, .mp3, .wav, .ogg, .opus, .aac, or .flac audio file' });
  }
  const contentLength = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_PC_AUDIO_BYTES) {
    return sendJson(res, 413, { error: 'That audio file is too large (max 250 MB)' });
  }
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const id = crypto.randomBytes(8).toString('hex');
  const fileName = `${id}${format.ext}`;
  const tmpFile = path.join(AUDIO_DIR, `${fileName}.part`);
  const finalFile = path.join(AUDIO_DIR, fileName);
  let total = 0;
  let head = Buffer.alloc(0);
  let tooBig = false;
  try {
    const out = fs.createWriteStream(tmpFile);
    await new Promise((resolve, reject) => {
      let failed = false;
      const fail = (err) => {
        if (failed) return;
        failed = true;
        out.destroy();
        reject(err);
      };
      req.on('data', (chunk) => {
        if (failed) return;
        total += chunk.length;
        if (total > MAX_PC_AUDIO_BYTES) {
          tooBig = true;
          req.destroy();
          return fail(new Error('too_large'));
        }
        if (head.length < 512) {
          head = Buffer.concat([head, chunk.subarray(0, 512 - head.length)]);
        }
        if (!out.write(chunk)) {
          req.pause();
          out.once('drain', () => req.resume());
        }
      });
      req.on('end', () => { if (!failed) out.end(() => resolve()); });
      req.on('error', fail);
      req.on('aborted', () => fail(new Error('aborted')));
      out.on('error', fail);
    });
  } catch (err) {
    fs.rmSync(tmpFile, { force: true });
    if (tooBig) return sendJson(res, 413, { error: 'That audio file is too large (max 250 MB)' });
    return sendJson(res, 400, { error: err?.message === 'aborted' ? 'Upload interrupted' : 'Couldn’t save the audio file' });
  }
  if (total === 0) {
    fs.rmSync(tmpFile, { force: true });
    return sendJson(res, 400, { error: 'That audio file is empty' });
  }
  if (looksUnsafeAudio(head)) {
    fs.rmSync(tmpFile, { force: true });
    return sendJson(res, 400, { error: 'That file doesn’t look like audio' });
  }
  fs.renameSync(tmpFile, finalFile);
  const label = cleanAudioLabel(rawLabel, filename);
  const entry = { id, label, file: fileName, contentType: format.contentType, size: total, createdAt: Date.now() };
  if (!Array.isArray(audioIndex[resolved.key])) audioIndex[resolved.key] = [];
  audioIndex[resolved.key].push(entry);
  saveAudioIndex();
  nudgeVideoRooms(resolved.key);
  const audioTracks = audioTracksForPcItem(resolved, { canDelete: true });
  const track = audioTracks.find((t) => t.id === id);
  return sendJson(res, 201, { track, audioTracks });
}

async function deleteVideoAudio(req, res, trackId) {
  if (!canManage(req)) return sendJson(res, 403, { error: 'Audio tracks are managed from the PC’s own devices' });
  if (!sameOriginPc(req)) return sendJson(res, 403, { error: 'Not allowed' });
  if (!AUDIO_TRACK_ID.test(trackId)) return sendJson(res, 404, { error: 'That audio track isn’t there any more' });
  let foundKey = null;
  let removed = null;
  for (const [vKey, list] of Object.entries(audioIndex)) {
    if (!Array.isArray(list)) continue;
    const idx = list.findIndex((t) => t && t.id === trackId);
    if (idx >= 0) {
      foundKey = vKey;
      [removed] = list.splice(idx, 1);
      if (!list.length) delete audioIndex[vKey];
      break;
    }
  }
  if (!foundKey || !removed) return sendJson(res, 404, { error: 'That audio track isn’t there any more' });
  const file = typeof removed.file === 'string' ? safeJoin(AUDIO_DIR, removed.file) : null;
  if (file) fs.rmSync(file, { force: true });
  saveAudioIndex();
  nudgeVideoRooms(foundKey);
  const resolved = { key: foundKey, type: /^yt:/.test(foundKey) ? 'youtube' : /^drive:/.test(foundKey) ? 'driveFile' : /^url:/.test(foundKey) ? 'link' : 'film', full: !/^(yt|drive|url):/.test(foundKey) ? resolveKey(foundKey) : null };
  return sendJson(res, 200, { ok: true, audioTracks: audioTracksForPcItem(resolved, { canDelete: true }) });
}

async function serveUploadedAudio(req, res, url) {
  const trackId = url.pathname.slice('/api/audio/'.length);
  if (!AUDIO_TRACK_ID.test(trackId)) return notFound(res);
  let entry = null;
  for (const list of Object.values(audioIndex)) {
    if (!Array.isArray(list)) continue;
    const hit = list.find((t) => t && t.id === trackId);
    if (hit) { entry = hit; break; }
  }
  if (!entry || typeof entry.file !== 'string') return notFound(res);
  const file = safeJoin(AUDIO_DIR, entry.file);
  if (!file || !AUDIO_EXT.has(path.extname(file).toLowerCase())) return notFound(res);
  return sendFile(req, res, file, 'private, max-age=3600', { 'Content-Type': entry.contentType || MIME[path.extname(file).toLowerCase()] || 'audio/mp4', 'X-Content-Type-Options': 'nosniff' });
}
function unmark(keys) {
  if (!keys.some((k) => marked.includes(k))) return;
  const gone = new Set(keys);
  marked = marked.filter((k) => !gone.has(k));
  saveMarked();
}
const shownRecent = () => recent
  .filter((r) => remoteTitle(r.movie) || fs.existsSync(resolveKey(r.movie) || ''))
  .map((r) => (remoteTitle(r.movie) ? { ...r, title: remoteTitle(r.movie) } : r));
function remember(room) {
  if (!room.movie || room.movie.startsWith('link:')) return;   // links expire; only files are worth resuming
  if (room.forgot === room.movie) return;                      // taken off the list while it plays here
  room.forgot = null;
  const entry = { movie: room.movie, pos: Math.floor(position(room)), at: Date.now() };
  if (room.length && room.length.movie === room.movie && room.length.secs > 0) entry.duration = Math.floor(room.length.secs);
  unmark([room.movie]);
  recent = [entry, ...recent.filter((r) => r.movie !== room.movie)].slice(0, 12);
  saveRecent();
}

// Off the list, and a room still playing it doesn't put it straight back.
function forgetRecent(movie) {
  unmark([movie]);
  recent = recent.filter((r) => r.movie !== movie);
  for (const room of rooms.values()) if (room.movie === movie) room.forgot = movie;
  saveRecent();
  broadcastAll({ type: 'recent', recent: shownRecent() });
}

// A picture for a room's card: the film's own frame, or YouTube's.
function thumbUrl(key) {
  if (!key) return null;
  if (ytKey(key)) return `https://i.ytimg.com/vi/${ytKey(key)}/mqdefault.jpg`;
  if (key.includes(':')) return null;
  const file = resolveKey(key);
  return file && VIDEO_EXT.has(path.extname(file).toLowerCase()) ? `/thumb/${encodeURIComponent(key)}` : null;
}

// What the players should load for the current pick.
function mediaFor(key) {
  if (!key) return null;
  if (key.startsWith('p2p:')) {
    const hostId = Number(key.slice(4));
    for (const r of rooms.values()) {
      if (r.p2p && r.p2p.hostId === hostId) {
        return { kind: 'p2p', title: r.p2p.title, hostId: r.p2p.hostId, hostName: r.p2p.hostName };
      }
    }
    return null;
  }
  if (key.startsWith('link:')) {
    const link = getLink(key.slice(5));
    if (!link) return null;
    const info = linkInfo(link);
    const uploaded = uploadedAudioFor(`url:${link.url}`);
    return uploaded.length ? { ...info, audioTracks: mergeAudioTracks(info.audioTracks || [], uploaded) } : info;
  }
  if (ytKey(key)) {
    const info = youtube.info(ytKey(key));
    const uploaded = uploadedAudioFor(key);
    return uploaded.length ? { ...info, audioTracks: mergeAudioTracks(info.audioTracks || [], uploaded) } : info;
  }
  if (driveKey(key)) {
    const info = drive.info(driveKey(key));
    const uploaded = uploadedAudioFor(key);
    return uploaded.length ? { ...info, audioTracks: mergeAudioTracks(info.audioTracks || [], uploaded) } : info;
  }
  const ext = path.extname(key);
  const vtt = key.slice(0, -ext.length) + '.vtt';
  const enc = (p) => '/media/' + p.split('/').map(encodeURIComponent).join('/');
  const dir = path.posix.dirname(key);
  const rel = (n) => (dir === '.' ? n : `${dir}/${n}`);
  const full = resolveKey(key);
  if (!full) return null;
  const side = sidecars(full);
  const uploaded = [...uploadedAudioFor(key)];
  if (inside(full, SANG_DIR)) {
    for (const k of Object.keys(audioIndex)) {
      if (/^(yt|drive|url):/.test(k)) continue;
      const origFull = resolveKey(k);
      if (origFull && keyOf(copyFor(origFull)) === key) {
        for (const t of uploadedAudioFor(k)) if (!uploaded.some((u) => u.id === t.id)) uploaded.push(t);
      }
    }
  }
  // Size and version (the same as the file's ETag): a phone with the film
  // saved checks its copy against them, and saves it afresh if it changed.
  let stat = null;
  try { stat = fs.statSync(full); } catch { /* gone: the player will say */ }
  return {
    title: path.basename(key, ext),
    kind: 'file',
    src: enc(key),
    ...(stat ? { size: stat.size, version: fileTag(stat), type: MIME[ext.toLowerCase()] || 'video/mp4' } : {}),
    subtitles: fs.existsSync(resolveKey(vtt) || '') ? enc(vtt) : null,
    subtitleTracks: side.subtitles.map((t) => ({ label: t.label, src: enc(rel(t.file)) })),
    audioTracks: mergeAudioTracks(side.audio.map((t) => ({ label: t.label, src: enc(rel(t.file)) })), uploaded),
  };
}

const insideNames = (room) => [...new Set(people(room).map((c) => c.name))];
const roomInfo = (room) => ({ id: room.id, name: room.name, locked: Boolean(room.pass) });

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}
// One message to many: made into text once, not once per person.
function sendMany(list, msg) {
  let data = null;
  for (const ws of list) {
    if (ws.readyState !== ws.OPEN) continue;
    data ??= JSON.stringify(msg);
    ws.send(data);
  }
}

// The room logic shared with the hosted Worker (room.js).
const titleOf = (movie) => {
  const link = movie.startsWith('link:') ? getLink(movie.slice(5)) : null;
  const yt = ytKey(movie), gd = driveKey(movie);
  return link ? link.title : yt ? `${youtube.title(yt)} (YouTube)` : gd ? `${drive.title(gd)} (Google Drive)` : path.basename(movie, path.extname(movie));
};
// May this be played (by this room, or by someone watching solo)?
const canSelect = (movie, room) => {
  if (movie.startsWith('link:')) return Boolean(getLink(movie.slice(5)));
  if (ytKey(movie)) return true;
  if (driveKey(movie)) return drive.known(driveKey(movie));
  if (hasDotSegment(movie)) return false;
  const file = resolveKey(movie);
  if (!file || !VIDEO_EXT.has(path.extname(file).toLowerCase())) return false;
  // A room that uses some libraries plays only their films.
  if (room?.libraries && !libraries().some((l) => room.libraries.includes(l.id) && l.sources.some((src) => src.folder === rootIdOf(movie) || src.film === movie))) return false;
  return fs.existsSync(file);
};
const engine = createRoomEngine({
  send,
  sendMany,
  close: (ws, code, why) => ws.close(code, why),
  settings: () => settings.get(),
  media: mediaFor,
  title: titleOf,
  canSelect,
  remember,
});
const { update, system, broadcast, broadcastState } = engine;

// A pasted link as something to play: { movie, title, pos }. Throws a
// DriveError, YouTubeError or LinkError that says what to do.
async function openLink(raw, { headers, title } = {}) {
  let gd = null, yt = null;
  try { gd = parseDrive(raw); } catch { gd = null; }
  if (gd) {
    await drive.check(gd.id);
    return { movie: `drive:${gd.id}`, title: drive.title(gd.id), pos: 0 };
  }
  try { yt = parseYouTube(raw); } catch { yt = null; }
  if (yt) return { movie: `yt:${yt.id}`, title: await youtube.check(yt.id), pos: yt.start };
  const link = await addLink({ ...parseLink(raw, headers), title: text(title) });
  return { movie: `link:${link.id}`, title: link.title, pos: 0 };
}

// Watching solo: no room, so the page asks here what to load. Whatever a room
// that uses every playlist may play, plays here.
//   POST /api/play   { movie } or { link, title?, headers? }  ->  { movie, media, pos }
async function playApi(req, res) {
  const body = await readJson(req);
  if (body === null || typeof body !== 'object') return sendJson(res, 400, { error: 'Expected JSON' });
  const link = text(body.link) || linkOfKey(text(body.movie));
  let found = { movie: text(body.movie), pos: 0 };
  if (link) {
    try { found = await openLink(link, body); } catch (err) {
      const known = err instanceof DriveError || err instanceof YouTubeError || err instanceof LinkError;
      if (!known) console.error(err);
      return sendJson(res, known ? 400 : 502, { error: known ? err.message : 'Something went wrong opening that link.' });
    }
  } else if (!found.movie || !canSelect(found.movie, null)) {
    return sendJson(res, 404, { error: 'That film isn’t there any more' });
  }
  return sendJson(res, 200, { movie: found.movie, media: mediaFor(found.movie), pos: found.pos });
}
const broadcastAll = (msg) => { for (const room of rooms.values()) broadcast(room, msg); };

// Converting files the browser can't play. The library is shared, so progress
// goes to every room.
const converter = createConverter({
  keyOf,
  resolve: resolveKey,
  targetFor: copyFor,
  stateFile: path.join(STATE_DIR, 'convert-queue.json'),
  onUpdate: (u) => {
    broadcastAll({ type: 'convert', ...u });
    const name = path.basename(u.path, path.extname(u.path));
    if (u.state === 'done') {
      broadcastAll({ type: 'library' });
      for (const room of rooms.values()) if (room.clients.size) system(room, `Converted ${name}: it's ready to play`);
    } else if (u.state === 'failed') {
      for (const room of rooms.values()) if (room.clients.size) system(room, `Couldn't convert ${name}: ${u.error}`);
    }
  },
});

// Close a room's connections, e.g. after its password changed (4401: sign in
// again) or the room was deleted (4404).
function kick(room, code, reason, keep = null) {
  for (const ws of room.clients.keys()) if (ws !== keep) ws.close(code, reason);
}

// ------------------------------------------------------------- rooms API
//   GET  /api/rooms                  the home page's list
//   POST /api/rooms                  {name, password?, maxPeople?}  make a room (4 people unless it says)
//   GET  /api/rooms/<id>             {id, name, locked, access}
//   POST /api/rooms/<id>/join        {password}  sign this device in
//   POST /api/rooms/<id>/password    {password}  set, change ('' removes); needs access
//   POST /api/rooms/<id>/leave       sign this device out
//   POST /api/rooms/<id>/edit        {name?, maxPeople?, rules?}  needs access
//   POST /api/rooms/<id>/delete      needs access
const BAD_MAX = 'A room’s limit is a whole number of people, 2 or more';
async function roomsApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean);    // ['api', 'rooms', id?, action?]
  const [, , id, action] = parts;
  if (parts.length > 4) return notFound(res);

  if (!id) {
    if (req.method === 'GET') {
      const list = [...rooms.values()]
        .map((room) => {
          const open = hasAccess(req, room);
          const media = open ? mediaFor(room.movie) : null;
          return {
            ...roomInfo(room),
            access: open,
            people: headcount(room),
            names: open ? insideNames(room) : [],
            maxPeople: room.maxPeople ?? null,
            watching: media ? media.title : null,
            thumb: open ? thumbUrl(room.movie) : null,
            playing: open && running(room),
            position: open && room.movie ? Math.floor(position(room)) : null,
            rate: room.rate,
            created: room.created,
            libraries: open ? room.libraries ?? null : null,
          };
        })
        .sort((a, b) => b.people - a.people || b.created - a.created);
      return sendJson(res, 200, { rooms: list });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
    const body = await readJson(req);
    const name = text(body?.name).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return sendJson(res, 400, { error: 'Give the room a name' });
    if (rooms.size >= 50) return sendJson(res, 400, { error: 'That’s a lot of rooms: delete one first' });
    if (body.password != null && typeof body.password !== 'string') return sendJson(res, 400, { error: 'A password is text' });
    const password = body.password ?? '';
    if (password.length > 200) return sendJson(res, 400, { error: 'That password is too long' });
    const maxPeople = newMax(body?.maxPeople, settings.get().maxPeople);
    if (maxPeople === undefined) return sendJson(res, 400, { error: BAD_MAX });
    const libs = Array.isArray(body?.libraries) ? body.libraries.filter((l) => libraries().some((x) => x.id === l)) : null;
    const room = makeRoom({ id: newRoomId(name), name, pass: password ? await hashPassword(password) : null, version: newVersion(), libraries: libs?.length ? libs : null, maxPeople });
    rooms.set(room.id, room);
    saveRooms();
    return sendJson(res, 201, roomInfo(room), room.pass ? { 'Set-Cookie': accessCookie(req, room) } : {});
  }

  const room = rooms.get(id);
  if (!room) return sendJson(res, 404, { error: 'There’s no room by that name any more' });

  if (!action) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Not allowed' });
    const open = hasAccess(req, room);
    return sendJson(res, 200, { ...roomInfo(room), access: open, ...(open ? { libraries: room.libraries ?? null, maxPeople: room.maxPeople ?? null, people: headcount(room), names: insideNames(room), canEdit: true, rules: readRules(room.rules), site: siteRules(settings.get()) } : {}) });
  }
  if (action === 'upload') {
    if (req.method !== 'PUT') return sendJson(res, 405, { error: 'Not allowed' });
    if (!settings.get().uploads) return sendJson(res, 403, { error: 'Sending films from phones is off in this Sang' });
    if (!hasAccess(req, room)) return sendJson(res, 403, { error: 'Sign in to the room first' });
    return receiveUpload(req, res, room, url);
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
  const body = await readJson(req);
  if (body === null) return sendJson(res, 400, { error: 'Expected JSON' });

  if (action === 'join') {
    if (!room.pass) return sendJson(res, 200, { ok: true });
    if (typeof body.password !== 'string') return sendJson(res, 400, { error: 'Type the room’s password' });
    // The try is counted before the password is checked (auth.js).
    const from = addressKey(clientAddress(req));
    const tryIt = limiter.attempt([`${from}|${room.id}`, `${from}|*`]);
    if (tryIt.wait > 0) {
      const secs = Math.ceil(tryIt.wait / 1000);
      return sendJson(res, 429, { error: `Too many wrong tries: wait ${secs} s`, retryAfter: secs }, { 'Retry-After': String(secs) });
    }
    let right = false;
    try { right = await checkPassword(body.password.slice(0, 200), room.pass); } finally { tryIt.done(right); }
    if (!right) return sendJson(res, 403, { error: 'Wrong password' });
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': accessCookie(req, room) });
  }

  if (action === 'leave') return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(req, room) });

  if (!hasAccess(req, room)) return sendJson(res, 403, { error: 'Sign in to the room first' });

  if (action === 'password') {
    if (body.password != null && typeof body.password !== 'string') return sendJson(res, 400, { error: 'A password is text' });
    const password = body.password ?? '';
    if (password.length > 200) return sendJson(res, 400, { error: 'That password is too long' });
    room.pass = password ? await hashPassword(password) : null;
    room.version++;                   // every earlier sign-in stops working
    saveRooms();
    const headers = room.pass ? { 'Set-Cookie': accessCookie(req, room) } : {};
    if (room.pass) {
      // Everyone else signs in again with the new password. The person who
      // changed it keeps going: their page reconnects with the new cookie.
      kick(room, 4401, 'The room password changed');
    }
    broadcastState(room);
    return sendJson(res, 200, { ok: true, locked: Boolean(room.pass) }, headers);
  }

  // Play, pause, skip and speed from outside a browser (the bar widget).
  if (action === 'control') {
    const by = cleanName(body.by) || 'Someone';
    if (!room.movie) return sendJson(res, 409, { error: 'Nothing is playing in this room' });
    const seconds = Math.min(Math.max(num(body.seconds) || 10, 1), 600);
    switch (text(body.action)) {
      case 'play': update(room, () => { room.playing = true; room.hold = null; }); break;
      case 'pause': update(room, () => { room.playing = false; }); break;
      case 'toggle': update(room, () => { room.playing = !room.playing; room.hold = null; }); break;
      case 'back': update(room, () => { room.pos = Math.max(0, room.pos - seconds); }); break;
      case 'forward': update(room, () => { room.pos += seconds; }); break;
      case 'faster':
      case 'slower': {
        const i = SPEEDS.indexOf(room.rate) + (body.action === 'faster' ? 1 : -1);
        if (i < 0 || i >= SPEEDS.length) break;
        update(room, () => { room.rate = SPEEDS[i]; room.boost = null; });
        system(room, `${by} set the speed to ${room.rate === 1 ? 'normal' : `${room.rate}×`}`);
        break;
      }
      default: return sendJson(res, 400, { error: 'Unknown action' });
    }
    return sendJson(res, 200, { ok: true, playing: room.playing, position: Math.floor(position(room)), rate: room.rate });
  }

  // Which libraries the room's films come from: a list of ids, or null for all.
  if (action === 'libraries') {
    if (!canManage(req)) return sendJson(res, 403, { error: 'Only people on the PC’s own devices choose a room’s playlists' });
    const want = body.libraries;
    if (want !== null && !Array.isArray(want)) return sendJson(res, 400, { error: 'Say which playlists (a list), or null for all' });
    const ids = want ? [...new Set(want)].filter((l) => libraries().some((x) => x.id === l)) : null;
    room.libraries = ids?.length ? ids : null;
    saveRooms();
    broadcast(room, { type: 'library' });
    return sendJson(res, 200, { ok: true, libraries: room.libraries });
  }

  // Its name, how many people it holds (null: only this Sang's limit) and its own
  // rules (only those given change). Its address stays the same.
  if (action === 'edit') {
    const name = body.name === undefined ? room.name : text(body.name).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return sendJson(res, 400, { error: 'Give the room a name' });
    const maxPeople = body.maxPeople === undefined ? room.maxPeople ?? null : cleanMax(body.maxPeople, settings.get().maxPeople);
    if (maxPeople === undefined) return sendJson(res, 400, { error: BAD_MAX });
    const rules = body.rules === undefined ? {} : cleanRules(body.rules, settings.get());
    if (rules === undefined) return sendJson(res, 400, { error: BAD_RULES });
    engine.edit(room, { name, maxPeople, rules: { ...room.rules, ...rules } });
    saveRooms();
    const n = headcount(room);
    return sendJson(res, 200, { ok: true, id: room.id, name, maxPeople, rules: readRules(room.rules), people: n, over: Boolean(maxPeople && n > maxPeople) });
  }

  if (action === 'delete') {
    kick(room, 4404, 'The room was deleted');
    rooms.delete(room.id);
    saveRooms();
    return sendJson(res, 200, { ok: true });
  }
  return notFound(res);
}

// ------------------------------------------------------------- admin API
// For the person at the PC: the Omarchy plugin and `bin/sang` sign requests
// with a token only something that can read the state folder's `secret` can
// make (X-Sang-Admin, see auth.js). Nothing here plays or pauses: that
// belongs to the room.
//   GET  /api/admin/status     rooms, people in each, switches, folders
//   POST /api/admin/settings   { videoCalls: false, maxPeople: 6, … }
//   POST /api/admin/folders    { add: "/abs/path" } | { remove: "<id>" }
//   POST /api/admin/kick       { room, id, minutes? }  (default 10 minutes)
const kicked = {
  until: new Map(),                     // "<room>|<address>" -> when they may come back
  block(room, address, minutes) { this.until.set(`${room.id}|${address}`, Date.now() + minutes * 60_000); },
  blocks(req, room) {
    const key = `${room.id}|${clientAddress(req)}`;
    const t = this.until.get(key);
    if (t && t < Date.now()) this.until.delete(key);
    return Boolean(t && t >= Date.now());
  },
};

function adminStatus() {
  return {
    password: gate.locked,
    settings: settings.get(),
    settingsFile: settings.file,
    folders: roots().map((r) => ({ id: r.id, name: r.name, dir: r.dir, kind: r.id === '' ? 'main' : r.id === 'sang' ? 'converted' : 'added' })),
    people: [...rooms.values()].reduce((n, r) => n + people(r).length, 0),
    rooms: [...rooms.values()].map((room) => ({
      ...roomInfo(room),
      watching: room.movie ? (mediaFor(room.movie)?.title ?? null) : null,
      playing: running(room),
      people: people(room).map((c) => ({ id: c.id, name: c.name, from: c.kind, call: Boolean(c.call), voice: c.voice })),
    })),
  };
}

async function adminApi(req, res, url) {
  if (!isAdmin(SECRET, req.headers['x-sang-admin'])) return sendJson(res, 403, { error: 'Not allowed' });
  const what = url.pathname.slice('/api/admin/'.length);
  if (what === 'status' && req.method === 'GET') return sendJson(res, 200, adminStatus());
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
  const body = await readJson(req);
  if (body === null) return sendJson(res, 400, { error: 'Expected JSON' });

  if (what === 'settings') {
    try { settings.patch(body); } catch (err) { return sendJson(res, 400, { error: err.message }); }
    for (const room of rooms.values()) engine.applySettings(room);
    return sendJson(res, 200, adminStatus());
  }
  if (what === 'folders') {
    const list = folders();
    if (typeof body.add === 'string') {
      // A folder added on the PC becomes a library of its own.
      let id;
      try { id = addFolder(body.add); } catch (err) { return sendJson(res, 400, { error: err.message }); }
      const libs = libraries();
      settings.setLibraries([...libs, { id: newLibraryId(path.basename(roots().find((r) => r.id === id).dir), libs), name: roots().find((r) => r.id === id).name, sources: [{ folder: id }], hidden: [] }]);
    } else if (typeof body.remove === 'string') {
      if (!list.some((f) => f.id === body.remove)) return sendJson(res, 404, { error: 'That folder isn’t in the library' });
      settings.setFolders(list.filter((f) => f.id !== body.remove));
      // Out of every library; a library that held only it goes too.
      settings.setLibraries(libraries().flatMap((l) => {
        if (!l.sources.some((x) => x.folder === body.remove)) return [l];
        const sources = l.sources.filter((x) => x.folder !== body.remove);
        return sources.length ? [{ ...l, sources }] : [];
      }));
    } else {
      return sendJson(res, 400, { error: 'Say which folder to add or remove' });
    }
    broadcastAll({ type: 'library' });
    return sendJson(res, 200, adminStatus());
  }
  if (what === 'kick') {
    const room = rooms.get(text(body.room));
    const entry = room && [...room.clients].find(([, c]) => c.id === num(body.id) && c.name);
    if (!entry) return sendJson(res, 404, { error: 'They’re not in that room any more' });
    const [ws, c] = entry;
    const minutes = Math.min(Math.max(num(body.minutes) || 10, 1), 24 * 60);
    kicked.block(room, c.address, minutes);
    send(ws, { type: 'kicked', text: 'You were removed from this room.' });
    ws.close(4003, 'You were removed from this room');
    system(room, `${c.name} was removed from the room`);
    return sendJson(res, 200, adminStatus());
  }
  return notFound(res);
}

// ------------------------------------------------------------ from a phone
// A phone sends a video of its own (PUT, the file as the body). It lands in
// "<movies>/From phones/" and starts for everyone in the room when it's in.
// PUT with a video type can't come from another site without a CORS
// preflight, which this server never answers.
const PHONE_DIR = 'From phones';
const MAX_UPLOAD = 20 * 1024 ** 3;
const uploading = new Set();             // targets being written right now

function uploadName(raw) {
  const base = String(raw ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').replace(/^\.+/, '').trim();
  const ext = path.extname(base).toLowerCase();
  if (!VIDEO_EXT.has(ext)) return null;
  const stem = base.slice(0, -ext.length).slice(0, 100).trim() || 'Video';
  return { stem, ext };
}

async function receiveUpload(req, res, room, url) {
  const name = uploadName(url.searchParams.get('name'));
  if (!name) return sendJson(res, 400, { error: 'That isn’t a video file the player knows (mp4, mov, webm, mkv)' });
  const size = Number(req.headers['content-length']);
  if (!Number.isSafeInteger(size) || size <= 0) return sendJson(res, 411, { error: 'The size of the file is missing' });
  if (size > MAX_UPLOAD) return sendJson(res, 413, { error: 'That file is over 20 GB' });
  if (uploading.size >= 2) return sendJson(res, 429, { error: 'Two videos are already on their way: try again when they’re in' });
  try {
    const { bavail, bsize } = await fsp.statfs(MOVIES_DIR);
    if (bavail * bsize < size + 512 * 1024 ** 2) return sendJson(res, 507, { error: 'The PC is out of disk space for that file' });
  } catch {}

  const dir = path.join(MOVIES_DIR, PHONE_DIR);
  await fsp.mkdir(dir, { recursive: true });
  let file;
  for (let n = 1; ; n++) {
    file = path.join(dir, `${name.stem}${n > 1 ? ` (${n})` : ''}${name.ext}`);
    if (!uploading.has(file) && !fs.existsSync(file)) break;
  }
  uploading.add(file);
  const part = path.join(dir, `.${path.basename(file)}.part`);
  const by = cleanName(url.searchParams.get('by')) || 'Someone';
  const title = path.basename(file, name.ext);
  system(room, `${by} is sending ${title} from their phone…`);
  try {
    let got = 0;
    req.on('data', (chunk) => { got += chunk.length; });
    await pipeline(req, fs.createWriteStream(part, { flags: 'wx' }));
    if (got !== size) throw new Error(`got ${got} of ${size} bytes`);
    await fsp.rename(part, file);
  } catch (err) {
    await fsp.rm(part, { force: true });
    uploading.delete(file);
    system(room, `${title} didn’t arrive from ${by}’s phone`);
    if (!res.headersSent && !res.destroyed) sendJson(res, 400, { error: 'The upload stopped before the end' });
    return console.error('upload:', err.message);
  }
  uploading.delete(file);
  const movie = keyOf(file);
  engine.start(room, movie);
  system(room, `${by} played ${title} from their phone`);
  return sendJson(res, 201, { ok: true, movie, title });
}

// ------------------------------------------------------------ the socket
const advancing = new WeakSet();          // rooms opening the next link of their queue
async function handle(room, ws, me, msg) {
  if (engine.handle(room, ws, me, msg)) return;   // sync, chat, calls: room.js
  if (!me.name) return;

  switch (msg.type) {
    case 'link': {
      // Parsing is guarded (a message can hold anything); what happens with a
      // Drive link after that is unchanged.
      const at = num(msg.pos) > 0 ? num(msg.pos) : 0;     // carrying on from where they were
      let gd = null;
      try { gd = parseDrive(msg.url); } catch { gd = null; }
      if (gd) {
        send(ws, { type: 'link-status', ok: true, pending: true, text: 'Checking the Drive file…' });
        let name;
        try { name = await drive.check(gd.id); } catch (err) {
          if (!(err instanceof DriveError)) console.error(err);
          return send(ws, { type: 'link-status', ok: false, text: err instanceof DriveError ? err.message : 'Couldn’t open that Drive link.' });
        }
        engine.start(room, `drive:${gd.id}`, { playing: msg.play !== false, pos: at });
        const warn = drive.playable(gd.id) ? '' : ' Devices that can’t play it as it is make an MP4 of it first.';
        send(ws, { type: 'link-status', ok: true, text: `Playing "${drive.title(gd.id)}" from Google Drive for everyone.${warn}` });
        return system(room, `${me.name} started ${drive.title(gd.id)} (Google Drive)`);
      }
      let yt = null;
      try { yt = parseYouTube(msg.url); } catch { yt = null; }
      if (yt) {
        send(ws, { type: 'link-status', ok: true, pending: true, text: 'Checking the YouTube video…' });
        let title;
        try { title = await youtube.check(yt.id); } catch (err) {
          return send(ws, { type: 'link-status', ok: false, text: err instanceof YouTubeError ? err.message : 'Couldn’t open that YouTube link.' });
        }
        engine.start(room, `yt:${yt.id}`, { playing: msg.play === true, pos: at || yt.start });
        send(ws, { type: 'link-status', ok: true, text: `Playing "${title}" for everyone.` });
        return system(room, `${me.name} started ${title} (YouTube)`);
      }
      let parsed;
      try {
        parsed = parseLink(msg.url, msg.headers);
        send(ws, { type: 'link-status', ok: true, pending: true, text: 'Checking the link…' });
        const link = await addLink({ ...parsed, title: text(msg.title) });
        engine.start(room, `link:${link.id}`, { playing: msg.play === true, pos: at });
        send(ws, { type: 'link-status', ok: true, text: `Playing "${link.title}" for everyone.` });
        return system(room, `${me.name} shared ${link.title}${link.kind === 'hls' ? ' (stream)' : ''}`);
      } catch (err) {
        const text = err instanceof LinkError ? err.message : 'Something went wrong opening that link.';
        if (!(err instanceof LinkError)) console.error(err);
        return send(ws, { type: 'link-status', ok: false, text });
      }
    }
    case 'convert':
    case 'cancel-convert': {
      const rel = typeof msg.path === 'string' ? msg.path : '';
      const full = resolveKey(rel);
      if (!full || !fs.existsSync(full) || !VIDEO_EXT.has(path.extname(full).toLowerCase()) || inside(full, SANG_DIR)) {
        return send(ws, { type: 'error', text: 'That file is not in the library any more.' });
      }
      if (msg.type === 'cancel-convert') return converter.cancel(rel);
      if (converter.start(rel, full, { keep: msg.keep === true })) system(room, `${me.name} started converting ${path.basename(rel, path.extname(rel))}`);
      return;
    }
    case 'queue-play-next': {
      // Every viewer says so when a film ends; only the first moves the queue on.
      // `after`: the film that ended (ignored once the room moved on).
      // `id`: the queue item they expect next; ignored unless it still is.
      // Older pages send no id: they're held off by `after` and by `advancing`.
      if (typeof msg.after === 'string' && room.movie !== msg.after) return;
      if (!Array.isArray(room.queue) || !room.queue.length) return;
      if (msg.id !== undefined && room.queue[0].id !== msg.id) return;
      if (advancing.has(room)) return;          // a link from the queue is still being checked
      const next = room.queue.shift();          // taken now, before anything waits
      keepTrail(room, next, mediaFor(room.movie)?.title);
      broadcastState(room);
      if (next.movie && engine.handle(room, ws, me, { type: 'select', movie: next.movie, play: true })) return;
      if (next.url) {
        advancing.add(room);
        try { await handle(room, ws, me, { type: 'link', url: next.url, title: next.title, play: true }); } finally { advancing.delete(room); }
      }
      return;
    }
    // Recently played is shared by every room: take one off, or put it back (undo).
    case 'forget-recent':
    case 'restore-recent': {
      const movie = typeof msg.movie === 'string' ? msg.movie : '';
      if (!movie) return;
      if (msg.type === 'forget-recent') return forgetRecent(movie);
      for (const r of rooms.values()) if (r.forgot === movie) r.forgot = null;
      if (!recent.some((r) => r.movie === movie) && (remoteTitle(movie) || resolveKey(movie))) {
        const entry = { movie, pos: Math.max(0, Math.floor(num(msg.pos) || 0)), at: Math.min(Date.now(), num(msg.at) || Date.now()) };
        recent = [...recent, entry].sort((a, b) => b.at - a.at).slice(0, 12);
      }
      saveRecent();
      return broadcastAll({ type: 'recent', recent: shownRecent() });
    }
  }
}

// /ws?room=<id>. A room with a password wants this device's cookie for it;
// without one the socket closes with 4401 and the page asks for the password.
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 16 * 1024,
  // The same Host check as every page (DNS rebinding), before the handshake.
  verifyClient: (info, done) => (hostAllowed(info.req) ? done(true) : done(false, 400, 'Unknown host name')),
});
// Connections from one address that haven't said hello yet, at most.
const MAX_UNNAMED_PER_ADDRESS = 20;
const unnamedFrom = (address) => {
  let n = 0;
  for (const room of rooms.values()) for (const c of room.clients.values()) if (!c.name && c.address === address) n++;
  return n;
};

wss.on('connection', (ws, req) => {
  // First of all, for those turned away below too: ws closes the socket itself
  // after a bad or too long message, and an error nobody listens to ends the server.
  ws.on('error', () => {});
  // H2 fix: refuse cross-origin browser WebSocket upgrades
  if (req.headers.origin) {
    try {
      if (new URL(req.headers.origin).host !== req.headers.host) return ws.close(4403, 'Cross-origin WebSocket refused');
    } catch {
      return ws.close(4403, 'Invalid origin');
    }
  }
  const why = gate.refusal(req);
  if (why) return ws.close(4403, why);
  const id = new URL(req.url, 'http://x').searchParams.get('room') || '';
  // A page from before rooms existed asks for no room: give it the first one.
  const room = id ? rooms.get(id) : rooms.values().next().value;
  if (!room) return ws.close(4404, 'No such room');
  if (!hasAccess(req, room)) return ws.close(4401, 'This room needs its password');
  if (kicked.blocks(req, room)) return ws.close(4003, 'You were removed from this room');

  const address = clientAddress(req);
  if (unnamedFrom(address) >= MAX_UNNAMED_PER_ADDRESS) return ws.close(4029, 'Too many connections');

  const me = { id: nextId++, address, kind: visitorKind(req) };
  ws.on('pong', () => engine.heard(room, me));
  ws.on('message', (data) => {
    if (!engine.allow(room, ws, me)) return;    // too many messages: dropped (room.js FLOOD)
    engine.heard(room, me);
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg && typeof msg.type === 'string' && rooms.get(room.id) === room) {
      handle(room, ws, me, msg).catch((err) => console.error('message:', msg.type, err));
    }
  });
  ws.on('close', (code) => engine.disconnect(room, ws, code));
  engine.connect(room, ws, me);
});

// Drop dead connections, and resend the clock now and then so players that
// drift get pulled back in line.
setInterval(() => {
  for (const room of rooms.values()) {
    for (const ws of engine.tick(room, Date.now(), timing)) ws.terminate();
    for (const ws of room.clients.keys()) ws.ping();
  }
}, PING_MS).unref();
setInterval(() => {
  for (const room of rooms.values()) if (running(room)) { broadcastState(room); remember(room); }
}, 4_000).unref();

// Uploads from phones can take longer than Node's default 5 minutes per request.
// Node has this limit only for the whole server, not per route, so it is off
// for every request; headersTimeout (60 s) still ends requests whose headers
// never finish arriving.
server.requestTimeout = 0;

server.listen(PORT, HOST, () => {
  console.log(`Watch party on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Movies from ${MOVIES_DIR}`);
  if (!fs.existsSync(MOVIES_DIR)) console.warn(`  (that folder does not exist yet: set MOVIES_DIR)`);
});

export { server };
