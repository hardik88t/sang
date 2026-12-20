// Talk to the running Sang from this PC (bin/sang and the Omarchy plugin use
// it). Everything prints JSON.
//
//   node ctl.js config                              this Sang's setup (port, folders, files), from .env
//   node ctl.js status                              rooms, who's in each, switches, library folders
//   node ctl.js settings [key=value …]              show or change switches (videoCalls=false maxPeople=6)
//   node ctl.js folder add <path> | remove <id>     library folders besides MOVIES_DIR
//   node ctl.js kick <room> <person id> [minutes]   remove someone from a room for a while
//   node ctl.js rooms                               every room, as JSON
//   node ctl.js control <room> <action> [seconds]   play | pause | toggle | back | forward | faster | slower
//   node ctl.js convert                             the conversion queue, as JSON
//   node ctl.js site                                whether Sang has a password for visitors from the internet
//   node ctl.js site-password [--clear]             set it (read from stdin) or remove it
//
// It runs on the server's own machine, so it signs itself in to locked rooms
// with the server's key, the way the mpv bridge does.
import './env.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cookieName, signRoom, adminToken } from './auth.js';
import { HERE } from './env.js';
import { settingsFile } from './settings.js';

const BASE = (process.env.WATCH_PARTY_URL || `http://127.0.0.1:${process.env.PORT || 8080}`).replace(/\/$/, '');
const STATE_DIR = path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'watch-party');
const BY = process.env.WATCH_PARTY_CTL_NAME || 'The PC';
const ACTIONS = ['play', 'pause', 'toggle', 'back', 'forward', 'faster', 'slower'];

// A cookie for every locked room.
function cookies() {
  try {
    const secret = fs.readFileSync(path.join(STATE_DIR, 'secret'));
    const saved = JSON.parse(fs.readFileSync(path.join(STATE_DIR, 'rooms.json'), 'utf8'));
    return saved.filter((r) => r.pass && /^[a-z0-9-]+$/.test(r.id))
      .map((r) => `${cookieName(r.id)}=${signRoom(secret, r.id, r.version)}`).join('; ');
  } catch {
    return '';
  }
}

function admin() {
  try { return adminToken(fs.readFileSync(path.join(STATE_DIR, 'secret'))); } catch { return ''; }
}

async function call(p, body) {
  const headers = { Cookie: cookies(), 'X-Sang-Admin': admin() };
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(4000) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}

const [cmd, room, action, seconds] = process.argv.slice(2);
// "true"/"false"/numbers from the command line, as the settings expect them.
const value = (v) => (v === 'true' ? true : v === 'false' ? false : /^-?\d+$/.test(v) ? Number(v) : v);
try {
  if (cmd === 'config') {
    const home = (p) => (p ? path.resolve(p.replace(/^~(?=$|\/)/, os.homedir())) : null);
    console.log(JSON.stringify({
      dir: HERE,
      port: Number(process.env.PORT) || 8080,
      host: process.env.HOST || '127.0.0.1',
      httpsPort: Number(process.env.SANG_HTTPS_PORT) || 8443,
      movies: home(process.env.MOVIES_DIR) || path.join(HERE, 'media'),
      converted: home(process.env.SANG_DIR) || path.join(HERE, 'converted'),
      settingsFile: settingsFile(),
      stateDir: STATE_DIR,
    }));
  } else if (cmd === 'status') {
    console.log(JSON.stringify(await call('/api/admin/status')));
  } else if (cmd === 'settings') {
    const pairs = process.argv.slice(3);
    if (!pairs.length) console.log(JSON.stringify((await call('/api/admin/status')).settings));
    else {
      const patch = Object.fromEntries(pairs.map((p) => { const i = p.indexOf('='); return [p.slice(0, i), value(p.slice(i + 1))]; }));
      console.log(JSON.stringify((await call('/api/admin/settings', patch)).settings));
    }
  } else if (cmd === 'folder' && (room === 'add' || room === 'remove') && action) {
    console.log(JSON.stringify((await call('/api/admin/folders', room === 'add' ? { add: path.resolve(action) } : { remove: action })).folders));
  } else if (cmd === 'kick' && room && action) {
    console.log(JSON.stringify((await call('/api/admin/kick', { room, id: Number(action), minutes: seconds ? Number(seconds) : undefined })).rooms));
  } else if (cmd === 'rooms') {
    console.log(JSON.stringify(await call('/api/rooms')));
  } else if (cmd === 'site') {
    console.log(JSON.stringify(await call('/api/site')));
  } else if (cmd === 'site-password') {
    // From stdin, so the password never shows in the process list.
    let password = null;
    if (room !== '--clear') {
      const chunks = [];
      for await (const c of process.stdin) chunks.push(c);
      password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
    }
    console.log(JSON.stringify(await call('/api/site', { password })));
  } else if (cmd === 'convert') {
    console.log(JSON.stringify(await call('/api/convert')));
  } else if (cmd === 'control' && /^[a-z0-9-]+$/.test(room || '') && ACTIONS.includes(action)) {
    console.log(JSON.stringify(await call(`/api/rooms/${room}/control`, { action, by: BY, ...(seconds ? { seconds: Number(seconds) } : {}) })));
  } else {
    console.error(`usage: ctl.js config | status | settings [k=v…] | folder add <path>|remove <id> | kick <room> <id> [minutes] | rooms | convert | site | site-password [--clear] | control <room> <${ACTIONS.join('|')}> [seconds]`);
    process.exit(64);
  }
} catch (err) {
  console.error(err.cause?.code === 'ECONNREFUSED' ? 'Sang is off' : err.message);
  process.exit(1);
}
