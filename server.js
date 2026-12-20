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
import { WebSocketServer } from 'ws';
import { parseLink, addLink, getLink, linkInfo, serveLink, LinkError } from './links.js';
import { createConverter } from './convert.js';
import { parseYouTube, createYouTube, YouTubeError } from './youtube.js';
import { parseDrive, createDrive, DriveError } from './drive.js';
import { createGate, fromInternet, LOGIN_PAGE } from './gate.js';
import { loadSecret, hashPassword, checkPassword, cookieName, signRoom, verifyRoom, parseCookies, setCookie, createLimiter, clientAddress, COOKIE_DAYS, isAdmin } from './auth.js';

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOVIES_DIR = path.resolve(expandHome(process.env.MOVIES_DIR || path.join(HERE, 'media')));
const PUBLIC_DIR = path.join(HERE, 'public');
const HLS_JS = path.join(HERE, 'node_modules', 'hls.js', 'dist', 'hls.min.js');

const VIDEO_EXT = new Set(['.mp4', '.m4v', '.webm', '.mov', '.mkv', '.ogv']);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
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
};
const AUDIO_EXT = new Set(['.m4a', '.aac', '.mp3', '.opus']);
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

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

async function sendFile(req, res, file, cacheControl) {
  let stat;
  try { stat = await fsp.stat(file); } catch { return notFound(res); }
  if (!stat.isFile()) return notFound(res);

  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = stat.size;
  // The ETag names this exact file: a phone saving a film in pieces checks
  // every piece against it, so a replaced file never mixes with the old one.
  const etag = fileTag(stat);
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cacheControl, ETag: etag, 'Last-Modified': stat.mtime.toUTCString() };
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Sang's own password, for visitors from the internet (Funnel): see gate.js.
  if (url.pathname === '/api/site/login') return siteLogin(req, res);
  if (url.pathname === '/api/site') return siteAdmin(req, res);
  if (!gate.allows(req)) return askSitePassword(req, res, url);
  if (url.pathname.startsWith('/api/rooms')) return roomsApi(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  // The conversion queue, for the bar widget on this PC only (see ctl.js).
  if (url.pathname === '/api/convert') {
    if (!isAdmin(SECRET, req.headers['x-sang-admin'])) return sendJson(res, 403, { error: 'Not allowed' });
    return sendJson(res, 200, { jobs: converter.list() });
  }

  if (url.pathname === '/api/movies') {
    return sendJson(res, 200, {
      dir: tilde(MOVIES_DIR),
      folders: roots().map((r) => ({ id: r.id, name: r.name, where: r.where })),
      movies: await listMovies(),
      recent: shownRecent(),
    });
  }

  if (url.pathname.startsWith('/link/')) return serveLink(req, res, url);

  if (url.pathname === '/vendor/hls.min.js') return sendFile(req, res, HLS_JS, 'public, max-age=86400');

  // Android's share sheet lands here (see share_target in the manifest). The
  // home page asks which room to play it in.
  if (url.pathname === '/share') {
    const q = new URLSearchParams();
    for (const k of ['title', 'text', 'url']) if (url.searchParams.get(k)) q.set(k, url.searchParams.get(k));
    res.writeHead(303, { Location: '/?' + new URLSearchParams({ share: q.toString() }) });
    return res.end();
  }

  if (url.pathname.startsWith('/media/')) {
    let key;
    try { key = decodeURIComponent(url.pathname.slice('/media/'.length)); } catch { return notFound(res); }
    const file = resolveKey(key);
    if (!file) return notFound(res);
    return sendFile(req, res, file, 'private, max-age=0');
  }

  // The home page lists the rooms; /r/<room> is a room.
  if (url.pathname === '/') return sendFile(req, res, path.join(PUBLIC_DIR, 'home.html'), 'no-cache');
  if (/^\/r\/[a-z0-9-]+\/?$/.test(url.pathname)) return sendFile(req, res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');

  const file = safeJoin(PUBLIC_DIR, url.pathname.slice(1));
  if (!file) return notFound(res);
  return sendFile(req, res, file, 'no-cache');
});

// A visitor from the internet without Sang's password: pages get the sign-in
// page, everything else a plain refusal. The icon is free, for that page.
function askSitePassword(req, res, url) {
  if (url.pathname === '/icons/icon.svg' && req.method === 'GET') return sendFile(req, res, path.join(PUBLIC_DIR, 'icons', 'icon.svg'), 'no-cache');
  if (req.method === 'GET' && (url.pathname === '/' || /^\/r\/[a-z0-9-]+\/?$/.test(url.pathname) || /text\/html/.test(req.headers.accept || ''))) {
    res.writeHead(401, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
    return res.end(LOGIN_PAGE);
  }
  return sendJson(res, 401, { error: 'Sang needs its password' });
}

async function siteLogin(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
  const body = await readJson(req);
  if (body === null) return sendJson(res, 400, { error: 'Expected JSON' });
  const key = `${clientAddress(req)}|site`;
  const wait = limiter.wait(key);
  if (wait > 0) {
    return sendJson(res, 429, { error: `Too many wrong tries: wait ${Math.ceil(wait / 1000)} s` }, { 'Retry-After': String(Math.ceil(wait / 1000)) });
  }
  if (!gate.locked) return sendJson(res, 200, { ok: true });
  if (!(await gate.check(String(body.password ?? '').slice(0, 200)))) {
    limiter.fail(key);
    return sendJson(res, 403, { error: 'Wrong password' });
  }
  limiter.ok(key);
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
const FOLDERS_FILE = path.join(STATE_DIR, 'folders.json');
let folders = [];                     // [{ id, dir }] added from the Library
try {
  folders = JSON.parse(fs.readFileSync(FOLDERS_FILE, 'utf8'))
    .filter((f) => f && /^[a-z0-9-]{1,40}$/.test(f.id) && f.id !== 'sang' && typeof f.dir === 'string' && path.isAbsolute(f.dir));
} catch { folders = []; }
const saveFolders = () => {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(FOLDERS_FILE, JSON.stringify(folders));
};
const tilde = (p) => {
  const home = os.homedir();
  return p === home || p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p;
};
// Every folder films come from, the movies folder first. `copies` is the
// folder in SANG_DIR its converted copies go to.
function roots() {
  const all = [{ id: '', dir: MOVIES_DIR }, ...folders];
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
  let st;
  try { st = fs.statSync(dir); } catch { return 'That folder isn’t there'; }
  if (!st.isDirectory()) return 'That isn’t a folder';
  for (const r of roots()) {
    if (inside(dir, r.dir)) return `That’s already in the library, inside ${r.where}`;
    if (inside(r.dir, dir)) return `That folder holds ${r.where}, which is already in the library`;
  }
  return null;
}
const ROOMS_FILE = path.join(STATE_DIR, 'rooms.json');
const youtube = createYouTube(STATE_DIR);
const ytKey = (key) => (/^yt:[\w-]{11}$/.test(key || '') ? key.slice(3) : null);
// Drive checks go out with a Referer the API key accepts (SANG_DRIVE_REFERER,
// or this server on localhost), just as a viewer's browser sends one.
const drive = createDrive(STATE_DIR, { referer: () => process.env.SANG_DRIVE_REFERER || `http://localhost:${PORT}/` });
const driveKey = (key) => (/^drive:[\w-]{20,}$/.test(key || '') ? key.slice(6) : null);
// Played from somewhere other than the movies folder, but worth resuming.
const remoteTitle = (key) => (ytKey(key) ? youtube.title(ytKey(key)) : driveKey(key) ? drive.title(driveKey(key)) : null);
const SECRET = loadSecret(STATE_DIR);
const gate = createGate({ stateDir: STATE_DIR, secret: SECRET });
const limiter = createLimiter();
setInterval(() => limiter.sweep(), 10 * 60_000).unref();

const rooms = new Map();            // id -> room
const CHAT_KEEP = 200;
let nextId = 1;

function makeRoom({ id, name, pass = null, version = 1, created = Date.now() }) {
  return {
    id, name, pass, version, created,
    movie: null, playing: false, pos: 0, at: Date.now(), hold: null, rate: 1,
    boost: null,                    // someone holding the video for 2×: { id, name, prev }
    clients: new Map(),             // ws -> { id, name, loading, voice, call, seen }
    dropped: new Map(),             // name -> when we last heard from someone whose connection broke
    chat: [],                       // recent chat, replayed to newcomers
  };
}

function saveRooms() {
  const list = [...rooms.values()].map(({ id, name, pass, version, created }) => ({ id, name, pass, version, created }));
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const tmp = ROOMS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, ROOMS_FILE);
}

try {
  for (const r of JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'))) {
    if (r && /^[a-z0-9-]{1,40}$/.test(r.id) && typeof r.name === 'string') rooms.set(r.id, makeRoom(r));
  }
} catch { /* first run */ }
// The first time, start with one open room so the old single-room setup carries on.
if (!fs.existsSync(ROOMS_FILE)) {
  rooms.set('movie-night', makeRoom({ id: 'movie-night', name: 'Movie night' }));
  saveRooms();
}

const slug = (name) => name.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
function newRoomId(name) {
  const base = slug(name) || 'room';
  let id = base, n = 2;
  while (rooms.has(id)) id = `${base}-${n++}`;
  return id;
}

const people = (room) => [...room.clients.values()].filter((c) => c.name);
// A video call holds at most this many people: each sends its camera to every
// other one, so the load on a phone grows with every person added.
const CALL_MAX = 4;
const inCall = (room) => people(room).filter((c) => c.call);
// Someone whose connection breaks doesn't hold the room up: it keeps playing
// for everyone else (and on their own device from its saved copy). Only if
// they're still gone DROP_PAUSE_MS after we last heard from them does the
// room pause, and anyone can press play again to carry on without them.
// A connection counts as broken once it has been silent for DEAD_MS (the
// server pings every PING_MS and each page also sends a ping of its own).
const PING_MS = Number(process.env.SANG_PING_MS) || 5_000;
const DEAD_MS = 15_000;
const QUIET_MS = 7_000;
const DROP_PAUSE_MS = Number(process.env.SANG_DROP_PAUSE_MS) || 30_000;
const waitingFor = (room) => (room.movie ? people(room).filter((c) => c.loading && !c.quiet).map((c) => c.name) : []);
const running = (room) => Boolean(room.movie && room.playing && !room.hold && waitingFor(room).length === 0);
const position = (room) => room.pos + (running(room) ? ((Date.now() - room.at) / 1000) * room.rate : 0);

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
const shownRecent = () => recent
  .filter((r) => remoteTitle(r.movie) || fs.existsSync(resolveKey(r.movie) || ''))
  .map((r) => (remoteTitle(r.movie) ? { ...r, title: remoteTitle(r.movie) } : r));
function remember(room) {
  if (!room.movie || room.movie.startsWith('link:')) return;   // links expire; only files are worth resuming
  const entry = { movie: room.movie, pos: Math.floor(position(room)), at: Date.now() };
  recent = [entry, ...recent.filter((r) => r.movie !== room.movie)].slice(0, 12);
  saveRecent();
}

// Freeze the clock at the current position, apply a change, restart the clock.
function update(room, change) {
  room.pos = position(room);
  room.at = Date.now();
  if (room.pos > 0) remember(room);   // keep the old movie's place before switching
  change();
  room.at = Date.now();
  broadcastState(room);
}

// What the players should load for the current pick.
function mediaFor(key) {
  if (!key) return null;
  if (key.startsWith('link:')) {
    const link = getLink(key.slice(5));
    return link ? linkInfo(link) : null;
  }
  if (ytKey(key)) return youtube.info(ytKey(key));
  if (driveKey(key)) return drive.info(driveKey(key));
  const ext = path.extname(key);
  const vtt = key.slice(0, -ext.length) + '.vtt';
  const enc = (p) => '/media/' + p.split('/').map(encodeURIComponent).join('/');
  const dir = path.posix.dirname(key);
  const rel = (n) => (dir === '.' ? n : `${dir}/${n}`);
  const full = resolveKey(key);
  if (!full) return null;
  const side = sidecars(full);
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
    audioTracks: side.audio.map((t) => ({ label: t.label, src: enc(rel(t.file)) })),
  };
}

const roomInfo = (room) => ({ id: room.id, name: room.name, locked: Boolean(room.pass) });

function stateMessage(room) {
  return {
    type: 'state',
    room: roomInfo(room),
    movie: room.movie,
    media: mediaFor(room.movie),
    playing: room.playing,
    running: running(room),
    pos: position(room),
    hold: room.hold,
    rate: room.rate,
    boost: room.boost ? { id: room.boost.id, name: room.boost.name } : null,
    waiting: waitingFor(room),
    users: people(room).map((c) => ({ id: c.id, name: c.name, voice: c.voice, call: c.call })),
    callMax: CALL_MAX,
  };
}

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg) {
  const data = JSON.stringify(msg);
  for (const ws of room.clients.keys()) if (ws.readyState === ws.OPEN) ws.send(data);
}
const broadcastAll = (msg) => { for (const room of rooms.values()) broadcast(room, msg); };
const broadcastState = (room) => broadcast(room, stateMessage(room));

function postChat(room, entry) {
  room.chat.push(entry);
  if (room.chat.length > CHAT_KEEP) room.chat.shift();
  broadcast(room, { type: 'chat', ...entry });
}

const system = (room, text) => postChat(room, { system: true, text, ts: Date.now() });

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
//   POST /api/rooms                  {name, password?}  make a room
//   GET  /api/rooms/<id>             {id, name, locked, access}
//   POST /api/rooms/<id>/join        {password}  sign this device in
//   POST /api/rooms/<id>/password    {password}  set, change ('' removes); needs access
//   POST /api/rooms/<id>/leave       sign this device out
//   POST /api/rooms/<id>/delete      needs access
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
            people: people(room).length,
            names: open ? people(room).map((c) => c.name) : [],
            watching: media ? media.title : null,
            playing: open && running(room),
            position: open && room.movie ? Math.floor(position(room)) : null,
            rate: room.rate,
            created: room.created,
          };
        })
        .sort((a, b) => b.people - a.people || b.created - a.created);
      return sendJson(res, 200, { rooms: list });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
    const body = await readJson(req);
    const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return sendJson(res, 400, { error: 'Give the room a name' });
    if (rooms.size >= 50) return sendJson(res, 400, { error: 'That’s a lot of rooms: delete one first' });
    const password = String(body?.password ?? '');
    if (password.length > 200) return sendJson(res, 400, { error: 'That password is too long' });
    const room = makeRoom({ id: newRoomId(name), name, pass: password ? await hashPassword(password) : null });
    rooms.set(room.id, room);
    saveRooms();
    return sendJson(res, 201, roomInfo(room), room.pass ? { 'Set-Cookie': accessCookie(req, room) } : {});
  }

  const room = rooms.get(id);
  if (!room) return sendJson(res, 404, { error: 'There’s no room by that name any more' });

  if (!action) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Not allowed' });
    return sendJson(res, 200, { ...roomInfo(room), access: hasAccess(req, room) });
  }
  if (action === 'upload') {
    if (req.method !== 'PUT') return sendJson(res, 405, { error: 'Not allowed' });
    if (!hasAccess(req, room)) return sendJson(res, 403, { error: 'Sign in to the room first' });
    return receiveUpload(req, res, room, url);
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Not allowed' });
  const body = await readJson(req);
  if (body === null) return sendJson(res, 400, { error: 'Expected JSON' });

  if (action === 'join') {
    if (!room.pass) return sendJson(res, 200, { ok: true });
    const keys = [`${clientAddress(req)}|${room.id}`, `${clientAddress(req)}|*`];
    const wait = Math.max(...keys.map((k) => limiter.wait(k)));
    if (wait > 0) {
      return sendJson(res, 429, { error: `Too many wrong tries: wait ${Math.ceil(wait / 1000)} s`, retryAfter: Math.ceil(wait / 1000) },
        { 'Retry-After': String(Math.ceil(wait / 1000)) });
    }
    if (!(await checkPassword(String(body.password ?? '').slice(0, 200), room.pass))) {
      keys.forEach((k) => limiter.fail(k));
      return sendJson(res, 403, { error: 'Wrong password' });
    }
    keys.forEach((k) => limiter.ok(k));
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': accessCookie(req, room) });
  }

  if (action === 'leave') return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(req, room) });

  if (!hasAccess(req, room)) return sendJson(res, 403, { error: 'Sign in to the room first' });

  if (action === 'password') {
    const password = String(body.password ?? '');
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
    const seconds = Math.min(Math.max(Number(body.seconds) || 10, 1), 600);
    switch (String(body.action)) {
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

  if (action === 'delete') {
    kick(room, 4404, 'The room was deleted');
    rooms.delete(room.id);
    saveRooms();
    return sendJson(res, 200, { ok: true });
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
  for (const c of room.clients.values()) c.loading = false;
  update(room, () => Object.assign(room, { movie, playing: false, pos: 0, hold: null }));
  remember(room);
  system(room, `${by} played ${title} from their phone`);
  return sendJson(res, 201, { ok: true, movie, title });
}

function endBoost(room, me) {
  if (!room.boost || room.boost.id !== me.id) return;
  const prev = room.boost.prev;
  update(room, () => { room.rate = prev; room.boost = null; });
}

// ------------------------------------------------------------ the socket
const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
const toSeconds = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

async function handle(room, ws, me, msg) {
  if (msg.type === 'ping') return send(ws, { type: 'pong' });
  if (msg.type === 'hello') {
    const name = cleanName(msg.name) || `Guest ${me.id}`;
    room.dropped.delete(name);                // back in time: nothing to pause for
    const rename = me.name && me.name !== name;
    const old = me.name;
    me.name = name;
    if (!old) {
      send(ws, { type: 'welcome', id: me.id, chat: room.chat });
      system(room, `${name} joined`);
    } else if (rename) {
      system(room, `${old} is now ${name}`);
    }
    return broadcastState(room);
  }
  if (!me.name) return;                     // say hello first

  switch (msg.type) {
    case 'link': {
      const gd = parseDrive(msg.url);
      if (gd) {
        send(ws, { type: 'link-status', ok: true, pending: true, text: 'Checking the Drive file…' });
        let name;
        try { name = await drive.check(gd.id); } catch (err) {
          if (!(err instanceof DriveError)) console.error(err);
          return send(ws, { type: 'link-status', ok: false, text: err instanceof DriveError ? err.message : 'Couldn’t open that Drive link.' });
        }
        for (const c of room.clients.values()) c.loading = false;
        update(room, () => Object.assign(room, { movie: `drive:${gd.id}`, playing: true, pos: 0, hold: null }));
        remember(room);
        const warn = drive.playable(gd.id) ? '' : ' It may not play in browsers (convert it to MP4 first).';
        send(ws, { type: 'link-status', ok: true, text: `Playing "${drive.title(gd.id)}" from Google Drive for everyone.${warn}` });
        return system(room, `${me.name} started ${drive.title(gd.id)} (Google Drive)`);
      }
      const yt = parseYouTube(msg.url);
      if (yt) {
        send(ws, { type: 'link-status', ok: true, pending: true, text: 'Checking the YouTube video…' });
        let title;
        try { title = await youtube.check(yt.id); } catch (err) {
          return send(ws, { type: 'link-status', ok: false, text: err instanceof YouTubeError ? err.message : 'Couldn’t open that YouTube link.' });
        }
        for (const c of room.clients.values()) c.loading = false;
        update(room, () => Object.assign(room, { movie: `yt:${yt.id}`, playing: false, pos: yt.start, hold: null }));
        remember(room);
        send(ws, { type: 'link-status', ok: true, text: `Playing "${title}" for everyone.` });
        return system(room, `${me.name} started ${title} (YouTube)`);
      }
      let parsed;
      try {
        parsed = parseLink(msg.url, msg.headers);
        send(ws, { type: 'link-status', ok: true, pending: true, text: 'Checking the link…' });
        const link = await addLink({ ...parsed, title: msg.title });
        for (const c of room.clients.values()) c.loading = false;
        update(room, () => Object.assign(room, { movie: `link:${link.id}`, playing: false, pos: 0, hold: null }));
        send(ws, { type: 'link-status', ok: true, text: `Playing "${link.title}" for everyone.` });
        return system(room, `${me.name} shared ${link.title}${link.kind === 'hls' ? ' (stream)' : ''}`);
      } catch (err) {
        const text = err instanceof LinkError ? err.message : 'Something went wrong opening that link.';
        if (!(err instanceof LinkError)) console.error(err);
        return send(ws, { type: 'link-status', ok: false, text });
      }
    }
    // Library folders: look through this PC's folders (no hidden ones) and add
    // or remove one. Not for visitors from the internet.
    case 'browse': {
      if (me.internet) return send(ws, { type: 'error', text: 'Folders can only be added from a device on your tailnet.' });
      const want = typeof msg.path === 'string' && path.isAbsolute(msg.path) ? path.resolve(msg.path) : os.homedir();
      let entries;
      try { entries = await fsp.readdir(want, { withFileTypes: true }); } catch {
        return send(ws, { type: 'browse', path: want, error: 'Can’t open that folder', dirs: [], parent: path.dirname(want) === want ? null : path.dirname(want) });
      }
      const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 500);
      return send(ws, { type: 'browse', path: want, where: tilde(want), dirs, home: os.homedir(),
        parent: path.dirname(want) === want ? null : path.dirname(want), problem: folderProblem(want) });
    }
    case 'add-folder': {
      if (me.internet || typeof msg.path !== 'string' || !path.isAbsolute(msg.path)) return;
      const dir = path.resolve(msg.path);
      const problem = folderProblem(dir);
      if (problem) return send(ws, { type: 'error', text: problem });
      const base = (path.basename(dir).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)) || 'folder';
      let id = base, n = 2;
      while (id === 'sang' || folders.some((f) => f.id === id)) id = `${base}-${n++}`;
      folders.push({ id, dir });
      saveFolders();
      broadcastAll({ type: 'library' });
      return system(room, `${me.name} added ${tilde(dir)} to the library`);
    }
    case 'remove-folder': {
      if (me.internet) return;
      const f = folders.find((x) => x.id === msg.id);
      if (!f) return;
      folders = folders.filter((x) => x !== f);
      saveFolders();
      broadcastAll({ type: 'library' });
      return system(room, `${me.name} took ${tilde(f.dir)} out of the library (its files are untouched)`);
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
    // Recently played is shared by every room: take one off, or put it back (undo).
    case 'forget-recent':
    case 'restore-recent': {
      const movie = typeof msg.movie === 'string' ? msg.movie : '';
      if (!movie) return;
      if (msg.type === 'forget-recent') {
        recent = recent.filter((r) => r.movie !== movie);
      } else if (!recent.some((r) => r.movie === movie) && (remoteTitle(movie) || resolveKey(movie))) {
        const entry = { movie, pos: Math.max(0, Math.floor(Number(msg.pos) || 0)), at: Math.min(Date.now(), Number(msg.at) || Date.now()) };
        recent = [...recent, entry].sort((a, b) => b.at - a.at).slice(0, 12);
      }
      saveRecent();
      return broadcastAll({ type: 'recent', recent: shownRecent() });
    }
    case 'select': {
      const movie = typeof msg.movie === 'string' ? msg.movie : '';
      const link = movie.startsWith('link:') ? getLink(movie.slice(5)) : null;
      const yt = ytKey(movie);
      const gd = driveKey(movie);
      const file = !link && !yt && !gd && resolveKey(movie);
      if (!link && !yt && !(gd && drive.known(gd)) && (!file || !fs.existsSync(file))) return send(ws, { type: 'error', text: 'That movie is not in the folder any more.' });
      for (const c of room.clients.values()) c.loading = false;
      // `play`: one click in the Library opens it and plays it; the room still
      // waits for every player to have loaded enough.
      update(room, () => Object.assign(room, { movie, playing: msg.play === true, pos: toSeconds(msg.pos) ?? 0, hold: null }));
      remember(room);
      return system(room, `${me.name} picked ${link ? link.title : yt ? `${youtube.title(yt)} (YouTube)` : gd ? `${drive.title(gd)} (Google Drive)` : path.basename(movie, path.extname(movie))}`);
    }
    case 'play':
      return update(room, () => {
        if (toSeconds(msg.pos) !== null) room.pos = msg.pos;
        room.playing = true;
        room.hold = null;
      });
    case 'pause':
      return update(room, () => {
        if (toSeconds(msg.pos) !== null) room.pos = msg.pos;
        room.playing = false;
      });
    case 'seek':
      if (toSeconds(msg.pos) === null) return;
      return update(room, () => { room.pos = msg.pos; });
    case 'rate': {
      const rate = Number(msg.rate);
      if (!SPEEDS.includes(rate) || rate === room.rate) return;
      update(room, () => { room.rate = rate; room.boost = null; });   // a chosen speed outlasts a hold
      return system(room, `${me.name} set the speed to ${rate === 1 ? 'normal' : `${rate}×`}`);
    }
    // Press and hold the video: 2× for everyone until they let go (or leave).
    case 'boost':
      if (msg.on) {
        if (room.boost || !room.movie) return;
        update(room, () => { room.boost = { id: me.id, name: me.name, prev: room.rate }; room.rate = 2; });
        return system(room, `${me.name} is holding for 2×`);
      }
      return endBoost(room, me);
    case 'hold':
      if (room.hold) return;
      update(room, () => { room.hold = { id: me.id, name: me.name }; });
      return system(room, `${me.name}: hold on!`);
    case 'release':
      if (!room.hold) return;
      return update(room, () => { room.hold = null; room.playing = true; });
    case 'loading': {
      const loading = Boolean(msg.loading);
      if (msg.movie !== room.movie) return;
      if (me.loading === loading) return;
      return update(room, () => { me.loading = loading; });
    }
    case 'force':                             // "play anyway"
      return update(room, () => { for (const c of room.clients.values()) c.loading = false; });
    // Voice chat. Each browser connects straight to the others (WebRTC); the
    // server only says who has their mic on and passes the setup messages
    // (offers, answers, network candidates) between two people in the room.
    case 'voice': {
      const on = Boolean(msg.on);
      if (me.voice === on) return;
      me.voice = on;
      return broadcastState(room);
    }
    case 'rtc': {
      const to = [...room.clients].find(([, c]) => c.id === msg.to && c.name);
      if (!to || to[1] === me || !msg.data || typeof msg.data !== 'object') return;
      return send(to[0], { type: 'rtc', from: me.id, data: msg.data });
    }
    // Video call: the same idea with cameras, for up to CALL_MAX people. The
    // server keeps who is in it (and whose camera and mic are on), turns away
    // anyone past the limit, and passes setup messages only between two
    // people who are both in the call.
    case 'call': {
      if (!msg.on) {
        if (!me.call) return;
        me.call = null;
        system(room, inCall(room).length ? `${me.name} left the call` : `${me.name} ended the call`);
        return broadcastState(room);
      }
      const media = { cam: msg.cam !== false, mic: msg.mic !== false };
      if (!me.call) {
        const n = inCall(room).length;
        if (n >= CALL_MAX) return send(ws, { type: 'call-full', max: CALL_MAX });
        system(room, n ? `${me.name} joined the call` : `${me.name} started a video call`);
      }
      me.call = media;
      return broadcastState(room);
    }
    case 'call-rtc': {
      if (!me.call || !msg.data || typeof msg.data !== 'object') return;
      const to = [...room.clients].find(([, c]) => c.id === msg.to && c.call);
      if (!to || to[1] === me) return;
      return send(to[0], { type: 'call-rtc', from: me.id, data: msg.data });
    }
    case 'react': {
      const emoji = String(msg.emoji ?? '').slice(0, 16);
      if (!emoji) return;
      return broadcast(room, { type: 'react', emoji, from: me.name, fromId: me.id });
    }
    case 'chat': {
      const text = String(msg.text ?? '').trim().slice(0, 1000);
      if (!text) return;
      return postChat(room, { from: me.name, fromId: me.id, text, ts: Date.now() });
    }
  }
}

// /ws?room=<id>. A room with a password wants this device's cookie for it;
// without one the socket closes with 4401 and the page asks for the password.
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws, req) => {
  if (!gate.allows(req)) return ws.close(4403, 'Sang needs its password');
  const id = new URL(req.url, 'http://x').searchParams.get('room') || '';
  // A page from before rooms existed asks for no room: give it the first one.
  const room = id ? rooms.get(id) : rooms.values().next().value;
  if (!room) return ws.close(4404, 'No such room');
  if (!hasAccess(req, room)) return ws.close(4401, 'This room needs its password');

  // internet: came in through Funnel, so may not look around this PC's folders.
  const me = { id: nextId++, name: '', loading: false, voice: false, call: null, seen: Date.now(), internet: fromInternet(req) };
  room.clients.set(ws, me);
  const heard = () => {
    me.seen = Date.now();
    if (me.quiet) update(room, () => { me.quiet = false; });
  };
  ws.on('pong', heard);
  ws.on('message', (data) => {
    heard();
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg && typeof msg.type === 'string' && rooms.get(room.id) === room) handle(room, ws, me, msg);
  });
  ws.on('close', (code) => {
    // 1001: the page was closed or left on purpose. Anything else may be a
    // dropped connection: give them DROP_PAUSE_MS to come back.
    if (me.name && code !== 1001 && !people(room).some((c) => c !== me && c.name === me.name)) room.dropped.set(me.name, me.seen);
    endBoost(room, me);
    update(room, () => room.clients.delete(ws));
    if (me.name) system(room, `${me.name} left` + (me.call ? (inCall(room).length ? ' (and the call)' : ', which ended the call') : ''));
  });
  send(ws, stateMessage(room));
});

// Drop dead connections, and resend the clock now and then so players that
// drift get pulled back in line.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const [ws, c] of room.clients) {
      if (now - c.seen > DEAD_MS) ws.terminate();
      // Silent a while (a ping or two missed): don't let them hold the room
      // up as "loading" while we find out whether they're gone.
      else if (!c.quiet && now - c.seen > QUIET_MS) update(room, () => { c.quiet = true; });
      else ws.ping();
    }
    for (const [name, since] of room.dropped) {
      if (people(room).some((c) => c.name === name)) { room.dropped.delete(name); continue; }
      if (now - since < DROP_PAUSE_MS) continue;
      room.dropped.delete(name);
      if (room.movie && room.playing) {
        update(room, () => { room.playing = false; });
        system(room, `Paused: ${name} lost their connection. Press play to carry on without them.`);
      }
    }
  }
}, PING_MS).unref();
setInterval(() => {
  for (const room of rooms.values()) if (running(room)) { broadcastState(room); remember(room); }
}, 4_000).unref();

// Uploads from phones can take longer than Node's default 5 minutes per request.
server.requestTimeout = 0;

server.listen(PORT, HOST, () => {
  console.log(`Watch party on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Movies from ${MOVIES_DIR}`);
  if (!fs.existsSync(MOVIES_DIR)) console.warn(`  (that folder does not exist yet: set MOVIES_DIR)`);
});

export { server };
