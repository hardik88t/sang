// One password for all of Sang: the rooms list, the library, every room.
//
// Once a Sang password is set (from the Omarchy plugin or `bin/sang`),
// everyone types it once per device, which then stays signed in for 30 days
// (an HttpOnly cookie signed by the server). Changing or removing the
// password signs every device out. This PC itself is never asked.
//
// Who is asking (visitorKind):
//   pc        straight to the server on this PC (no proxy in between)
//   tailnet   through Tailscale from a tailnet device: Tailscale adds
//             Tailscale-User-Login, and drops any copy a visitor sends
//   internet  through Tailscale Funnel: X-Forwarded-For, but no login
//   network   straight from another device on the home network
// Settings: `trustTailnet` lets tailnet devices skip the password; `guests`
// off keeps internet visitors out entirely. Without a password, Sang isn't
// open to the internet at all.
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword, checkPassword, signRoom, verifyRoom, parseCookies, setCookie, COOKIE_DAYS } from './auth.js';

export const SITE_COOKIE = 'sang_site';
const SCOPE = '*site*';      // signs like a room no room can be

const loopback = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
export function visitorKind(req) {
  if (!loopback(req.socket?.remoteAddress)) return 'network';
  if (req.headers['x-forwarded-for']) return req.headers['tailscale-user-login'] ? 'tailnet' : 'internet';
  return 'pc';
}

export function createGate({ stateDir, secret, settings = () => ({}) }) {
  const file = path.join(stateDir, 'site.json');
  let site = { pass: null, version: 1 };
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    // The password is kept hashed: { salt, hash } (see auth.js).
    const pass = s?.pass && typeof s.pass.salt === 'string' && typeof s.pass.hash === 'string' ? { salt: s.pass.salt, hash: s.pass.hash } : null;
    if (s && typeof s.version === 'number') site = { pass, version: s.version };
  } catch { /* no password yet */ }

  const save = () => {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(site), { mode: 0o600 });
  };

  return {
    get locked() { return Boolean(site.pass); },
    // Why this request may not use Sang, or null if it may.
    refusal(req) {
      const kind = visitorKind(req);
      if (kind === 'pc') return null;
      const s = settings();
      if (kind === 'internet' && s.guests === false) return 'Sang isn’t open to visitors from the internet.';
      if (kind === 'internet' && !site.pass) return 'Sang has no password yet, so it isn’t open to the internet.';
      if (kind === 'tailnet' && s.trustTailnet) return null;
      if (!site.pass) return null;
      return verifyRoom(secret, SCOPE, site.version, parseCookies(req.headers.cookie)[SITE_COOKIE]) ? null : 'Sang needs its password';
    },
    // Only the password stands between this request and Sang.
    asksPassword(req) { return this.refusal(req) === 'Sang needs its password'; },
    // A new password (or null for none) signs every device out.
    async set(password) {
      site = { pass: password ? await hashPassword(password) : null, version: site.version + 1 };
      save();
    },
    check: (password) => (site.pass ? checkPassword(password, site.pass) : Promise.resolve(true)),
    cookie: (req) => setCookie(req, SITE_COOKIE, signRoom(secret, SCOPE, site.version), COOKIE_DAYS * 86400),
  };
}

// What a visitor without the cookie sees instead of Sang.
export const LOGIN_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sang</title>
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<style>
  :root { color-scheme: dark light; --bg: #0b0b0f; --card: #16161f; --line: rgba(255,255,255,.14); --text: #f4f4f5; --dim: #a1a1aa; }
  @media (prefers-color-scheme: light) { :root { --bg: #f8f8fa; --card: #fff; --line: rgba(0,0,0,.14); --text: #111116; --dim: #52525b; } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: var(--bg); color: var(--text); font: 16px system-ui, sans-serif; padding: 20px; }
  form { width: min(320px, 100%); display: grid; gap: 12px; text-align: center; }
  img { width: 60px; height: 60px; margin: 0 auto 4px; border-radius: 14px; }
  h1 { margin: 0; font-size: 22px; }
  p { margin: 0; color: var(--dim); font-size: 14px; }
  .pw-wrap { position: relative; display: grid; }
  input, button { font: inherit; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: inherit; }
  .pw-wrap input { padding-right: 44px; }
  .pw-eye { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 34px; height: 34px; padding: 0; border: 0; background: none; color: var(--dim); cursor: pointer; }
  #go { background: #ffb938; color: #15131a; border: 0; font-weight: 700; cursor: pointer; }
  #go:disabled { opacity: .6; cursor: default; }
  #err { color: #ff7a7a; min-height: 1.2em; }
</style>
</head>
<body>
<form id="f">
  <img src="/icons/icon.svg" alt="">
  <h1>Sang</h1>
  <p>Type Sang's password to join.</p>
  <div class="pw-wrap">
    <input id="pw" type="password" autocomplete="current-password" placeholder="Password" required autofocus>
    <button type="button" class="pw-eye" id="eye" aria-label="Show password">👁</button>
  </div>
  <button id="go">Join</button>
  <p id="err"></p>
</form>
<script>
document.getElementById('eye').onclick = () => {
  const pw = document.getElementById('pw');
  pw.type = pw.type === 'password' ? 'text' : 'password';
};
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  const go = document.getElementById('go');
  err.textContent = '';
  go.disabled = true;
  try {
    const res = await fetch('/api/site/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }) });
    if (res.ok) return location.reload();
    err.textContent = (await res.json().catch(() => ({}))).error || 'That didn’t work';
  } catch { err.textContent = 'Can’t reach Sang'; }
  finally { go.disabled = false; }
};
</script>
</body>
</html>
`;

// What a visitor sees when Sang is closed to them (not a password question).
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const CLOSED_PAGE = (why) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Sang</title><link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0d12;color:#eee;font:16px system-ui,sans-serif;text-align:center}img{width:64px;height:64px}p{color:#aaa}</style>
</head><body><main><img src="/icons/icon.svg" alt=""><h1>Sang</h1><p>${esc(why)}</p></main></body></html>`;
