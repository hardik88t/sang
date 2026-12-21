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
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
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
export function createLimiter({ free = 3, maxWaitMs = 5 * 60_000 } = {}) {
  const tries = new Map();          // key -> { fails, until, seen }
  const wait = (key, now = Date.now()) => Math.max(0, (tries.get(key)?.until || 0) - now);
  return {
    // Milliseconds still to wait before this key may try again.
    wait,
    fail(key, now = Date.now()) {
      const t = tries.get(key) || { fails: 0, until: 0 };
      t.fails++;
      t.seen = now;
      if (t.fails >= free) t.until = now + Math.min(maxWaitMs, 1000 * 2 ** (t.fails - free));
      tries.set(key, t);
    },
    ok(key) { tries.delete(key); },
    sweep(now = Date.now()) {
      for (const [k, t] of tries) if (now - t.seen > maxWaitMs * 2) tries.delete(k);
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
