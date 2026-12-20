// Control the watch party from this PC without a browser (the bar widget
// uses it through `watch-party rooms` and `watch-party control`).
//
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
try {
  if (cmd === 'rooms') {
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
    console.error(`usage: ctl.js rooms | convert | site | site-password [--clear] | control <room> <${ACTIONS.join('|')}> [seconds]`);
    process.exit(64);
  }
} catch (err) {
  console.error(err.cause?.code === 'ECONNREFUSED' ? 'The watch party is off' : err.message);
  process.exit(1);
}
