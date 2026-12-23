// Room passwords and staying signed in.
//
// A room may have a password. It is kept only as a salted scrypt hash. Once
// someone types it, their browser gets a signed cookie for that room
// (httpOnly, SameSite=Strict, 30 days), so they aren't asked again on that
// device. Each room has a password version: changing the password bumps it,
// which makes every earlier cookie for the room stop working.
//
// Wrong guesses are slowed down per address: after a few, each further try
// has to wait longer (up to five minutes).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const COOKIE_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 32;

// The key that signs cookies, made once and kept next to the rooms.
export function loadSecret(stateDir) {
  const file = path.join(stateDir, 'secret');
  try {
    const s = fs.readFileSync(file);
    if (s.length >= 32) return s;
  } catch { /* first run */ }
  const s = crypto.randomBytes(32);
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}

export function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(String(password), salt, KEYLEN, SCRYPT, (err, key) => {
      if (err) reject(err);
      else resolve({ salt: salt.toString('base64'), hash: key.toString('base64') });
    });
  });
}

export function checkPassword(password, stored) {
  return new Promise((resolve) => {
    if (!stored?.salt || !stored?.hash) return resolve(false);
    crypto.scrypt(String(password), Buffer.from(stored.salt, 'base64'), KEYLEN, SCRYPT, (err, key) => {
      if (err) return resolve(false);
      const want = Buffer.from(stored.hash, 'base64');
      resolve(want.length === key.length && crypto.timingSafeEqual(want, key));
    });
  });
}

// ------------------------------------------------------------------ cookies
export const cookieName = (roomId) => `wp_${roomId}`;

function mac(secret, text) {
  return crypto.createHmac('sha256', secret).update(text).digest('base64url');
}

// "<version>.<expires>.<signature>", signed over the room id as well.
export function signRoom(secret, roomId, version, now = Date.now()) {
  const exp = Math.floor(now / 1000) + COOKIE_DAYS * 86400;
  return `${version}.${exp}.${mac(secret, `${roomId}.${version}.${exp}`)}`;
}

// For tools on the server's own machine (the bar widget, through ctl.js),
// which can read the key: the same signature over a name no room can have.
export const adminToken = (secret, now = Date.now()) => signRoom(secret, '*admin*', 0, now);
export const isAdmin = (secret, value, now = Date.now()) => verifyRoom(secret, '*admin*', 0, value, now);

export function verifyRoom(secret, roomId, version, value, now = Date.now()) {
  const m = /^(\d+)\.(\d+)\.([\w-]+)$/.exec(value || '');
  if (!m || Number(m[1]) !== version || Number(m[2]) * 1000 < now) return false;
  const want = Buffer.from(mac(secret, `${roomId}.${m[1]}.${m[2]}`));
  const got = Buffer.from(m[3]);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    // A malformed value ("a=%") is kept as it came: it just won't match anything.
    let value;
    try { value = decodeURIComponent(raw); } catch { value = raw; }
    out[part.slice(0, i).trim()] = value;
  }
  return out;
}

// Secure everywhere except plain http to a bare IP address (the README's
// http://100.x.y.z:8080 fallback), where browsers would drop a Secure cookie.
function secureFor(req) {
  if (req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted) return true;
  const host = String(req.headers.host || '');
  return !/^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(host) || host.startsWith('127.');
}

export function setCookie(req, name, value, maxAgeSeconds) {
  return [`${name}=${encodeURIComponent(value)}`, 'Path=/', `Max-Age=${maxAgeSeconds}`, 'HttpOnly', 'SameSite=Strict',
    ...(secureFor(req) ? ['Secure'] : [])].join('; ');
}

// ------------------------------------------------------------ wrong guesses
// Every try is counted before the (slow) password check starts, so a burst of
// tries sent at once is slowed down just like tries sent one after another,
// and only a few tries per key may be checked at the same time.
export function createLimiter({ free = 3, maxWaitMs = 5 * 60_000, maxInFlight = 2 } = {}) {
  const tries = new Map();          // key -> { fails, until, seen, inflight }
  const wait = (key, now = Date.now()) => Math.max(0, (tries.get(key)?.until || 0) - now);
  const count = (key, now) => {
    const t = tries.get(key) || { fails: 0, until: 0, inflight: 0 };
    t.fails++;
    t.seen = now;
    if (t.fails >= free) t.until = now + Math.min(maxWaitMs, 1000 * 2 ** (t.fails - free));
    tries.set(key, t);
    return t;
  };
  return {
    // Milliseconds still to wait before this key may try again.
    wait,
    fail(key, now = Date.now()) { count(key, now); },
    ok(key) { tries.delete(key); },
    // Reserve one try for every key at once. { wait } > 0: refused, nothing
    // counted. Otherwise the try is counted as a wrong one now; call
    // done(true) once the password turned out right to clear the keys, and
    // done(false) (or done(true)) in every case to free the slot.
    attempt(keys, now = Date.now()) {
      const list = [].concat(keys);
      let w = 0;
      for (const k of list) {
        w = Math.max(w, wait(k, now));
        if ((tries.get(k)?.inflight || 0) >= maxInFlight) w = Math.max(w, 1000);
      }
      if (w > 0) return { wait: w, done() {} };
      const held = list.map((k) => {
        const t = count(k, now);
        t.inflight = (t.inflight || 0) + 1;
        return [k, t];
      });
      let settled = false;
      return {
        wait: 0,
        done(ok) {
          if (settled) return;
          settled = true;
          for (const [k, t] of held) {
            t.inflight--;
            if (ok && tries.get(k) === t) tries.delete(k);
          }
        },
      };
    },
    sweep(now = Date.now()) {
      for (const [k, t] of tries) if (!t.inflight && now - t.seen > maxWaitMs * 2) tries.delete(k);
    },
  };
}

const isLoopback = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
export function clientAddress(req) {
  if (isLoopback(req.socket?.remoteAddress)) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress || '?';
}
