// Accounts on the hosted Sang: PBKDF2-SHA-256 from Web Crypto (no WebAssembly,
// so it fits the Workers CPU limit), a random salt per user and the
// iteration count kept per row so it can rise later. Sessions are a random
// 32-byte token in an HttpOnly cookie; only its SHA-256 is stored.

import { addressKey } from '../../address.js';

export const ITERATIONS = 100_000;          // Workers' PBKDF2 limit
export const SESSION_DAYS = 30;
export const COOKIE = 'sang_session';

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16)), iterations = ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return { hash: b64(bits), salt: b64(salt), iterations };
}

export async function checkPassword(password, row) {
  const { hash } = await hashPassword(password, unb64(row.salt), row.iterations);
  const a = unb64(hash), b = unb64(row.pass_hash);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];   // constant time
  return diff === 0;
}

export const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export const sessionCookie = (token, maxAge = SESSION_DAYS * 86400) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

// The signed-in user for a request, or null.
export async function currentUser(env, req) {
  const token = cookies(req)[COOKIE];
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await env.DB.prepare(
    'SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
  ).bind(await sha256(token), Date.now()).first();
  return row || null;
}

export async function startSession(env, userId) {
  const token = newToken();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, Date.now() + SESSION_DAYS * 86400_000).run();
  return token;
}

// A link that signs one account in, once, without its password. The word in it
// goes after the # (see index.js), and only its SHA-256 is stored.
export const LOGIN_LINK_MS = 24 * 60 * 60_000;
export async function newLoginLink(env, userId, now = Date.now()) {
  const token = newToken();
  await env.DB.prepare('INSERT INTO login_links (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, now, now + LOGIN_LINK_MS).run();
  return { token, expiresAt: now + LOGIN_LINK_MS };
}
// The account a link is for, or null. Deleted as it's read, so two taps at once can't both use it.
export async function useLoginLink(env, token, now = Date.now()) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await env.DB.prepare('DELETE FROM login_links WHERE token_hash = ? RETURNING user_id, expires_at').bind(await sha256(token)).first();
  return row && row.expires_at > now ? row.user_id : null;
}

// Sign-in attempts are counted per (username, address) and, more loosely, per
// address and per username from anywhere, in fixed 15-minute windows. Each
// attempt is reserved with atomic upserts *before* the slow password hash, so
// parallel tries can't slip past the limit, and a window that has run out
// starts again from 1. A success releases its own reservation: it clears the
// (username, address) row and gives back one try on the other two.
export const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_LIMITS = { pair: 5, addr: 30, name: 30 };
const loginKeys = (username, ip) => {
  const from = addressKey(ip);
  return { pair: `ua:${username}|${from}`, addr: `a:${from}`, name: `u:${username}` };
};

const bumpLogin = (env, key, now) => env.DB.prepare(
  'INSERT INTO login_fails (key, count, until) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET '
  + 'count = CASE WHEN login_fails.until <= ? THEN 1 ELSE login_fails.count + 1 END, '
  + 'until = CASE WHEN login_fails.until <= ? THEN ? ELSE login_fails.until END '
  + 'RETURNING count, until',
).bind(key, now + LOGIN_WINDOW_MS, now, now, now + LOGIN_WINDOW_MS).first();

// Reserve one sign-in try. Returns 0 when it may go ahead, else the wait in ms.
export async function reserveLogin(env, username, ip, now = Date.now()) {
  const k = loginKeys(username, ip);
  const pair = await bumpLogin(env, k.pair, now);
  const addr = await bumpLogin(env, k.addr, now);
  let wait = 0;
  // Past the limit, wait 30 s, doubling with each further try, never past the window's end
  // (so a few typos don't cost the full 15 minutes).
  if (pair && pair.count > LOGIN_LIMITS.pair) {
    wait = Math.max(wait, Math.min(pair.until - now, 30_000 * 2 ** Math.min(pair.count - LOGIN_LIMITS.pair - 1, 10)));
  }
  if (addr && addr.count > LOGIN_LIMITS.addr) wait = Math.max(wait, addr.until - now);
  if (wait > 0) return wait;
  // Counted only for a try that goes ahead, so one address can't use up a name's tries for everyone.
  const name = await bumpLogin(env, k.name, now);
  return name && name.count > LOGIN_LIMITS.name ? name.until - now : 0;
}
export function loginSucceeded(env, username, ip) {
  const k = loginKeys(username, ip);
  return env.DB.batch([
    env.DB.prepare('DELETE FROM login_fails WHERE key = ?').bind(k.pair),
    env.DB.prepare('UPDATE login_fails SET count = MAX(count - 1, 0) WHERE key IN (?, ?)').bind(k.addr, k.name),
  ]);
}

// Same work as checking a real password, for a username that doesn't exist,
// so the answer's timing doesn't tell which usernames do.
const DUMMY_ROW = { salt: 'AAAAAAAAAAAAAAAAAAAAAA==', pass_hash: b64(new Uint8Array(32)), iterations: ITERATIONS };
export async function checkLogin(password, user) {
  if (!user) { await checkPassword(password, DUMMY_ROW); return false; }
  return checkPassword(password, user);
}

// Housekeeping, run now and then: expired sessions, sign-in links and finished login windows.
export const cleanupAuth = (env, now = Date.now()) => env.DB.batch([
  env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
  env.DB.prepare('DELETE FROM login_links WHERE expires_at <= ?').bind(now),
  env.DB.prepare('DELETE FROM login_fails WHERE until <= ?').bind(now),
]);
