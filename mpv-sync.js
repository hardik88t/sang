#!/usr/bin/env node
// Watch along in mpv on the PC: mpv joins Sang like another
// viewer. Play, pause and seek in mpv go to everyone; what the others do
// moves mpv. For a converted file mpv plays the original MKV next to it
// (full quality, 5.1 sound, its own subtitles), kept in step with the MP4
// the browsers play.
//
//   node mpv-sync.js [file]          file: something in the movies folder to start
//   options: --url http://127.0.0.1:8080  --name "Alex (mpv)"  --movies /path/to/films
//            --room movie-night (default: the room with the most people in it)
//            -- <extra mpv options>
//
// mpv runs on the same PC as the server, so for a room with a password it
// signs its own cookie with the server's key instead of asking for it.
import { HERE } from './env.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { cookieName, signRoom } from './auth.js';

// ------------------------------------------------------------------ options
const argv = process.argv.slice(2);
const dash = argv.indexOf('--');
const mpvExtra = dash === -1 ? [] : argv.slice(dash + 1);
const args = dash === -1 ? argv : argv.slice(0, dash);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const expand = (p) => (p?.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const BASE = (opt('url', process.env.WATCH_PARTY_URL || `http://127.0.0.1:${process.env.PORT || 8080}`)).replace(/\/$/, '');
const NAME = opt('name', process.env.WATCH_PARTY_NAME || `${os.userInfo().username} (mpv)`);
const MOVIES = path.resolve(expand(opt('movies', process.env.MOVIES_DIR || path.join(HERE, 'media'))));
let ROOM = opt('room', process.env.WATCH_PARTY_ROOM || '');
const STATE_DIR = path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'watch-party');
const startFile = args[0] ? path.resolve(expand(args[0])) : null;

const log = (...a) => console.log('[mpv-sync]', ...a);
const fail = (text) => { console.error(`watch-party mpv: ${text}`); process.exit(1); };

// --------------------------------------------------------------------- mpv
const sock = path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), `watch-party-mpv-${process.pid}.sock`);
const mpv = spawn('mpv', ['--idle=yes', '--force-window=yes', '--keep-open=yes', '--pause',
  `--input-ipc-server=${sock}`, '--title=Watch party · ${?media-title:${media-title}}${!media-title:waiting for a movie}',
  ...mpvExtra], { stdio: ['ignore', 'inherit', 'inherit'] });
mpv.on('error', () => fail('mpv is not installed'));
mpv.on('exit', () => { ws?.close(); fs.rmSync(sock, { force: true }); process.exit(0); });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => mpv.kill());

let ipc;
let reqId = 0;
const pending = new Map();
function command(...cmd) {
  return new Promise((resolve) => {
    if (!ipc) return resolve(null);
    const id = ++reqId;
    pending.set(id, resolve);
    ipc.write(JSON.stringify({ command: cmd, request_id: id }) + '\n');
  });
}
const get = async (prop) => (await command('get_property', prop))?.data ?? null;
const set = (prop, value) => command('set_property', prop, value);
const osd = (text, ms = 2500) => command('show-text', text, ms);

async function connectMpv() {
  for (let i = 0; i < 100; i++) {
    try {
      ipc = await new Promise((resolve, reject) => {
        const c = net.connect(sock, () => resolve(c));
        c.once('error', reject);
      });
      break;
    } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  if (!ipc) fail("mpv didn't start");
  let buf = '';
  ipc.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.request_id && pending.has(m.request_id)) { pending.get(m.request_id)(m); pending.delete(m.request_id); }
      else if (m.event) onMpvEvent(m);
    }
  });
  ipc.on('close', () => mpv.kill());
  await command('observe_property', 1, 'pause');
  await command('observe_property', 2, 'paused-for-cache');
  await command('observe_property', 3, 'seeking');
}

// --------------------------------------------------------------- the room
let ws;
let state = null;          // last room state
let stateAt = 0;           // when it arrived
let movies = [];           // /api/movies, to find originals of converted files
let roots = [];            // the library's folders: [{ id, dir }], the movies folder first
let current = null;        // room movie key mpv has loaded
let localPath = null;      // what mpv was told to play for it
let ready = false;         // mpv has the file open and playing position known
let appliedPause = true;   // the pause value we last put on mpv (or saw)
let ourSeeks = 0;         // seeks we asked mpv for that it hasn't reported yet
let userSeek = false;
let reported = null;
let roomShown = false;

const rate = () => state?.rate || 1;
const expectedPos = () => (state ? state.pos + (state.running ? ((Date.now() - stateAt) / 1000) * rate() : 0) : 0);
const send = (m) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));

async function loadMovies() {
  try {
    const data = await (await fetch(`${BASE}/api/movies`)).json();
    movies = data.movies || [];
    roots = (data.folders || []).map((f) => ({ id: f.id, dir: path.resolve(expand(f.where)) }));
  } catch { movies = []; }
  if (!roots.length) roots = [{ id: '', dir: MOVIES }];
}
// A library name ("Show/Ep 1.mkv", "@videos/Clip.mp4") and the file it is.
function fileFor(key) {
  const m = /^@([a-z0-9-]+)\/(.+)$/.exec(key);
  const root = m ? roots.find((r) => r.id === m[1]) : roots.find((r) => !r.id) || { dir: MOVIES };
  return root ? path.join(root.dir, ...(m ? m[2] : key).split('/')) : null;
}
function keyFor(full) {
  const root = roots.filter((r) => full.startsWith(r.dir + path.sep)).sort((a, b) => b.dir.length - a.dir.length)[0];
  return root ? (root.id ? `@${root.id}/` : '') + path.relative(root.dir, full).split(path.sep).join('/') : null;
}

// The room plays `key`; mpv plays the best local copy of it.
function sourceFor(key, media) {
  if (key.startsWith('link:')) return { src: BASE + media.src };
  // YouTube: mpv plays the page itself, through yt-dlp (mpv's ytdl hook).
  if (media.kind === 'youtube') return { src: media.url };
  // Google Drive: the same API address the browsers use, with a Referer the key allows.
  if (media.kind === 'drive') return { src: media.src, opts: `,referrer=${BASE}/` };
  const original = movies.find((m) => m.convertedTo === key);
  const pick = original ? original.path : key;
  const full = fileFor(pick);
  if (full && fs.existsSync(full)) return { src: full, subs: !original && media.subtitles ? BASE + media.subtitles : null };
  return { src: BASE + media.src, subs: media.subtitles ? BASE + media.subtitles : null };
}

async function applyState(s) {
  if (s.movie === current && stale(s)) return;
  state = s;
  stateAt = Date.now();
  if (s.movie !== current) {
    current = s.movie;
    ready = false;
    reported = null;
    if (!s.movie || !s.media) { localPath = null; await command('stop'); return; }
    // A film shared straight from someone's device (P2P) has no address mpv
    // can open: leave it to the browsers, without holding the room up.
    if (s.media.kind === 'p2p' || (!s.media.src && !s.media.url)) {
      localPath = null;
      await command('stop');
      osd(`Watch party: ${s.media.title || 'this film'} plays only in the browsers`, 4000);
      return;
    }
    if (!s.movie.startsWith('link:') && s.media.kind !== 'youtube') await loadMovies();
    const { src, subs, opts = '' } = sourceFor(s.movie, s.media);
    localPath = src;
    report(true);
    appliedPause = true;
    await command('loadfile', src, 'replace', -1, `pause=yes,start=${Math.max(0, expectedPos()).toFixed(2)}${opts}`);
    if (subs) await command('sub-add', subs, 'select', 'Subtitles');
    osd(`Watch party: ${s.media.title}`);
    return;
  }
  await sync();
}

async function sync() {
  if (!state?.movie || !ready || userSeek) return;   // a seek made in mpv is on its way to the room
  const want = !state.running;
  if (want !== appliedPause) { appliedPause = want; await set('pause', want); }
  const pos = await get('time-pos');
  if (pos === null) return;
  const target = expectedPos();
  const drift = pos - target;
  if (Math.abs(drift) > (state.running ? 1 : 0.15)) {
    ourSeeks++;
    await command('seek', target.toFixed(3), 'absolute+exact');
    await set('speed', rate());
  } else if (state.running && Math.abs(drift) > 0.25) {
    await set('speed', rate() * (drift > 0 ? 0.95 : 1.05));
  } else {
    await set('speed', rate());
  }
}

// Take what we just told the room as done, so the 1 s sync doesn't pull mpv
// back before the room's answer arrives.
let mine = null;           // the change we just sent, until the room confirms it
function expect(change) {
  if (!state) return;
  state = { ...state, pos: expectedPos(), ...change };
  stateAt = Date.now();
  mine = { pos: state.pos, playing: state.playing, until: Date.now() + 2000 };
}

// A room state sent before ours reached the server: don't let it pull mpv back.
function stale(s) {
  if (!mine) return false;
  if (Date.now() > mine.until) { mine = null; return false; }
  const confirms = s.playing === mine.playing && Math.abs(s.pos - mine.pos) < 1.5;
  if (confirms) mine = null;
  return !confirms;
}

function report(loading) {
  if (!current || loading === reported) return;
  reported = loading;
  send({ type: 'loading', movie: current, loading });
}

async function onMpvEvent(m) {
  if (process.env.WATCH_PARTY_DEBUG) log('mpv', JSON.stringify(m), { ourSeeks, userSeek, appliedPause });
  if (m.event === 'file-loaded') {
    const p = await get('path');
    if (localPath && p !== localPath) return pickedInMpv(p);
  } else if (m.event === 'playback-restart') {
    ourSeeks = 0;
    if (!ready) { ready = true; userSeek = false; report(false); return sync(); }
    if (userSeek) {
      userSeek = false;
      const pos = await get('time-pos');
      if (pos !== null) { expect({ pos }); send({ type: 'seek', pos }); }
    }
  } else if (m.event === 'seek') {
    if (ourSeeks > 0) ourSeeks--;
    else if (ready) userSeek = true;
  } else if (m.event === 'property-change') {
    if (m.name === 'pause' && typeof m.data === 'boolean' && ready) {
      if (m.data === appliedPause) return;
      appliedPause = m.data;
      const pos = await get('time-pos');
      expect({ ...(pos !== null && { pos }), playing: !m.data, running: !m.data });
      send({ type: m.data ? 'pause' : 'play', ...(pos !== null && { pos }) });
    } else if ((m.name === 'paused-for-cache' || m.name === 'seeking') && ready) {
      report(Boolean(m.data));
    }
  } else if (m.event === 'end-file' && m.reason === 'error') {
    osd(state?.media?.kind === 'youtube' ? "mpv couldn't open this YouTube video (yt-dlp)" : "mpv couldn't open this one", 4000);
    report(false);                    // don't keep the room waiting for a file mpv can't play
  }
}

// Something else was opened in mpv (dragged in, from the playlist): if it is
// in the movies folder, it becomes the room's movie.
async function pickedInMpv(p) {
  const key = await roomKeyFor(p);
  if (!key) { osd('Not in Sang’s library: only you see this one', 4000); return; }
  localPath = p;
  send({ type: 'select', movie: key });
}

// The movie the room should play for a local file: itself if browsers can
// play it, else its converted copy.
async function roomKeyFor(full) {
  await loadMovies();
  const key = keyFor(full);
  if (!key) return null;
  const m = movies.find((x) => x.path === key);
  if (!m) return null;
  if (m.playable) return key;
  if (m.convertedTo) return m.convertedTo;
  return { unplayable: key, reason: m.reason };
}

// ------------------------------------------------------------------- start
await connectMpv();
await loadMovies();
let startKey = null;
if (startFile) {
  startKey = await roomKeyFor(startFile);
  if (!startKey) fail(`${startFile} isn't in Sang's library (${MOVIES}, or a folder added in the Library)`);
  if (typeof startKey === 'object') {
    osd(`Convert this one in the Library first so phones can play it (${startKey.reason})`, 8000);
    log(`${startKey.unplayable} needs converting first: open the Library and press Convert.`);
    startKey = null;
  }
}

// Which room, and the cookie that lets us in if it has a password.
async function roomAccess() {
  if (!ROOM) {
    try {
      const { rooms } = await (await fetch(`${BASE}/api/rooms`)).json();
      ROOM = rooms[0]?.id || '';      // listed busiest first
    } catch { /* server not up yet: try again on reconnect */ }
  }
  let cookie = '';
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(STATE_DIR, 'rooms.json'), 'utf8')).find((r) => r.id === ROOM);
    if (saved?.pass) cookie = `${cookieName(ROOM)}=${signRoom(fs.readFileSync(path.join(STATE_DIR, 'secret')), ROOM, saved.version)}`;
  } catch { /* no rooms file or key: an open room needs neither */ }
  return cookie;
}

async function connect() {
  const cookie = await roomAccess();
  if (!ROOM) { setTimeout(connect, 2000); return; }
  ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws?room=${encodeURIComponent(ROOM)}`, { headers: cookie ? { Cookie: cookie } : {} });
  ws.on('open', () => {
    send({ type: 'hello', name: NAME });
    reported = null;
    if (startKey) { send({ type: 'select', movie: startKey }); startKey = null; }
  });
  ws.on('message', (d) => {
    let m;
    try { m = JSON.parse(d); } catch { return; }
    if (m.type === 'state') { if (m.room && !roomShown) { roomShown = true; log(`in room "${m.room.name}" (${BASE}/r/${m.room.id})`); } applyState(m); }
    else if (m.type === 'react') osd(m.emoji, 1500);
    else if (m.type === 'chat' && !m.system && m.from !== NAME) osd(`${m.from}: ${m.text}`, 5000);
    else if (m.type === 'error') osd(m.text, 5000);
  });
  ws.on('close', (code) => {
    if (code === 4404) fail(`there's no room "${ROOM}"`);
    osd('Lost the watch party: reconnecting…', 3000);
    setTimeout(connect, 2000);
  });
  ws.on('error', () => {});
}
connect();
setInterval(sync, 1000);
