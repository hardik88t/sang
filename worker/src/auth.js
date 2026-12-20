// Accounts on the hosted Sang: PBKDF2-SHA-256 from Web Crypto (no WebAssembly,
// so it fits the Workers CPU limit), a random salt per user and the
// iteration count kept per row so it can rise later. Sessions are a random
// 32-byte token in an HttpOnly cookie; only its SHA-256 is stored.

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

// Five wrong tries per username or address, then a wait that doubles, up to 15 minutes.
export async function loginWait(env, keys) {
  const now = Date.now();
  let wait = 0;
  for (const key of keys) {
    const row = await env.DB.prepare('SELECT count, until FROM login_fails WHERE key = ?').bind(key).first();
    if (row && row.count >= 5 && row.until > now) wait = Math.max(wait, row.until - now);
  }
  return wait;
}
export async function loginFailed(env, keys) {
  for (const key of keys) {
    const row = await env.DB.prepare('SELECT count FROM login_fails WHERE key = ?').bind(key).first();
    const count = (row?.count || 0) + 1;
    const until = Date.now() + (count >= 5 ? Math.min(15 * 60_000, 30_000 * 2 ** (count - 5)) : 15 * 60_000);
    await env.DB.prepare('INSERT INTO login_fails (key, count, until) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET count = ?, until = ?')
      .bind(key, count, until, count, until).run();
  }
}
export const loginOk = (env, keys) => env.DB.batch(keys.map((k) => env.DB.prepare('DELETE FROM login_fails WHERE key = ?').bind(k)));
