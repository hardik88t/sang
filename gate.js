// A password for all of Sang, for visitors from the internet.
//
// With Tailscale Funnel on, Sang's https address is open to anyone with the
// link. Setting a Sang password (from the bar widget) makes such visitors
// type it once per device; the device then stays signed in for 30 days
// (an HttpOnly cookie signed by the server). Changing or removing the
// password signs every device out.
//
// Who counts as "from the internet": a request that came in through
// Tailscale (it carries X-Forwarded-For) without a tailnet identity.
// Tailscale adds Tailscale-User-Login for people on the tailnet, and drops
// any copy a visitor sends, so Funnel visitors can't fake one. People on
// the tailnet and this PC itself are never asked.
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword, checkPassword, signRoom, verifyRoom, parseCookies, setCookie, COOKIE_DAYS } from './auth.js';

export const SITE_COOKIE = 'sang_site';
const SCOPE = '*site*';      // signs like a room no room can be

export function fromInternet(req) {
  return Boolean(req.headers['x-forwarded-for']) && !req.headers['tailscale-user-login'];
}

export function createGate({ stateDir, secret }) {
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
    // May this request use Sang?
    allows(req) {
      if (!site.pass || !fromInternet(req)) return true;
      return verifyRoom(secret, SCOPE, site.version, parseCookies(req.headers.cookie)[SITE_COOKIE]);
    },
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
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0e0d12; color: #eee; font: 16px system-ui, sans-serif; }
  form { width: min(320px, 86vw); display: grid; gap: 12px; text-align: center; }
  img { width: 64px; height: 64px; margin: 0 auto 4px; }
  h1 { margin: 0; font-size: 22px; }
  p { margin: 0; color: #aaa; font-size: 14px; }
  input, button { font: inherit; padding: 12px 14px; border-radius: 12px; border: 1px solid #333; background: #1b1922; color: inherit; }
  button { background: #ffb938; color: #15131a; border: 0; font-weight: 600; }
  #err { color: #ff7a7a; min-height: 1.2em; }
</style>
</head>
<body>
<form id="f">
  <img src="/icons/icon.svg" alt="">
  <h1>Sang</h1>
  <p>Type Sang's password to join.</p>
  <input id="pw" type="password" autocomplete="current-password" placeholder="Password" required autofocus>
  <button>Join</button>
  <p id="err"></p>
</form>
<script>
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  err.textContent = '';
  try {
    const res = await fetch('/api/site/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }) });
    if (res.ok) return location.reload();
    err.textContent = (await res.json().catch(() => ({}))).error || 'That didn’t work';
  } catch { err.textContent = 'Can’t reach Sang'; }
};
</script>
</body>
</html>
`;
