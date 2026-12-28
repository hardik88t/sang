// Sang, hosted: the same page as the PC's Sang, served by a Cloudflare Worker,
// with each room in a Durable Object (./room.js) and accounts in D1.
//
// - Account-only: signed-in users make and join rooms, and manage libraries.
//   New users join via a 1-time invite link from the admin (or open sign-ups).
// - Rooms, libraries and media are public, unlisted or private (./access.js);
//   every route here answers only what the account asking may see.
// - Films come from links (Drive, YouTube, direct) and from libraries of shared
//   Drive folders (./libraries.js), straight from there. Only a copy of one in
//   Sang's own storage (./copies.js) streams through here.
//
// Bindings (see wrangler.example.jsonc): DB (D1), ROOMS (the Room class),
// ASSETS (Sang's public/ folder), and for copies FILMS (an R2 bucket) and COPIER. Settings: SANG_PUBLIC_URL, SANG_SWITCHES,
// SANG_SIGNUPS ("open" or "closed"). Secrets: SANG_DRIVE_KEY, SANG_YOUTUBE_KEY
// (optional), SANG_SETUP_CODE.
import { Room, checkLink, siteSwitches } from './room.js';
import { Copier } from './copier.js';
import { copiesApi, copiesOn, copyWork, serveCopy, setTrusted, storageApi, tidyCopies } from './copies.js';
import { currentUser, startSession, hashPassword, sha256, newToken, cookies, sessionCookie, COOKIE, reserveLogin, loginSucceeded, checkLogin, cleanupAuth, newLoginLink, useLoginLink } from './auth.js';
import { canOpen, forget, isAdded, isBlocked, isLevel, listedFor, remember } from './access.js';
import { canSeeDriveFilm, ensureOwnedMedia, keepWatched, librariesApi, libraryMovies, mediaApi, mediaCounts, openByLink, roomLibraryIds, usableLibraries, videoApi } from './libraries.js';
import { audioApi, audioStorageOn, deleteUserAudioFiles } from './audio.js';
import { playApi } from './play.js';
import { serveZip } from './zips.js';
import { castApi } from './cast.js';
import { SCHEMA, checkValue } from '../../switches.js';
import { BAD_RULES, cleanMax, cleanRules, newMax, readRules, siteRules } from '../../room.js';
import { lookUpDrive, driveMedia } from '../../sources.js';

export { Room, Copier };

// Relay (TURN) for calls that can't connect directly, e.g. on a VPN. Only for
// signed-in people; without TURN_KEY_ID and TURN_KEY_API_TOKEN, STUN only.
async function iceApi(env, user) {
  if (!user) return json(401, { error: 'Sign in first' });
  const stun = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return json(200, { iceServers: stun, relay: false });
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 86400 }),
    });
    const body = r.ok ? await r.json() : null;
    if (Array.isArray(body?.iceServers) && body.iceServers.length) return json(200, { iceServers: body.iceServers, relay: true });
  } catch {}
  return json(200, { iceServers: stun, relay: false });
}

const json = (status, body, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const ROOM_ID = /^[a-z0-9-]{1,60}$/;
const MAX_KEY = 2100;     // a video's key: a link's is the whole link
const INVITE_CODE = /^[a-f0-9]{16,32}$/;
const INVITE_TTL_MS = 24 * 60 * 60_000;

// Cache "at least one user exists" per DB handle so unauthenticated hits to /
// and /login don't run COUNT(*) on D1 on every request.
const hasAdminDb = new WeakSet();
async function hasAnyUser(env) {
  if (hasAdminDb.has(env.DB)) return true;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (row?.n > 0) { hasAdminDb.add(env.DB); return true; }
  return false;
}

async function getSiteConfig(env) {
  let signups = env.SANG_SIGNUPS === 'open' ? 'open' : 'closed';
  let rawSwitches = env.SANG_SWITCHES || '{}';
  try {
    const { results } = await env.DB.prepare('SELECT key, value FROM site_settings').all();
    for (const r of results || []) {
      if (r.key === 'signups' && (r.value === 'open' || r.value === 'closed')) signups = r.value;
      if (r.key === 'switches') rawSwitches = r.value;
    }
  } catch { /* before 0003_admin migration */ }
  const switches = siteSwitches({ SANG_SWITCHES: rawSwitches });
  return { signups, switches, rawSwitches: JSON.stringify(switches) };
}

// Requests that change something must come from Sang's own page: a browser
// always sends Origin on them (and Sec-Fetch-Site), and another site's page
// can't send them. No header at all (scripts, tests) is let through: there is
// no browser cookie to borrow there.
function sameOrigin(req, url, env) {
  const origin = req.headers.get('Origin');
  if (origin) {
    if (origin === url.origin) return true;
    try { return Boolean(env.SANG_PUBLIC_URL) && origin === new URL(env.SANG_PUBLIC_URL).origin; } catch { return false; }
  }
  const site = req.headers.get('Sec-Fetch-Site');
  if (site) return site === 'same-origin' || site === 'none';
  return true;
}
const plainHttp = (env) => { try { return new URL(env.SANG_PUBLIC_URL).protocol === 'http:'; } catch { return false; } };
const isJson = (req) => (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() === 'application/json';

// Turn a WebSocket away so the page can tell why (4401 not signed in, 4003
// not allowed, 4404 no room): refusing the upgrade with an HTTP status shows
// up in the browser only as 1006, and the page would keep retrying.
function refuseSocket(code, reason) {
  const { 0: client, 1: ws } = new WebSocketPair();
  ws.accept();
  ws.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}

// Close every connection of an account in the rooms it may be in (its name in
// a room's live summary, or a room joined in the last few minutes).
async function dropAccountEverywhere(env, username) {
  let rows = [];
  const like = `%"${username.replace(/[\\%_]/g, (c) => `\\${c}`)}"%`;
  try {
    ({ results: rows } = await env.DB.prepare(
      "SELECT id, name FROM rooms WHERE active_names LIKE ? ESCAPE '\\' OR last_used_at > ? LIMIT 200",
    ).bind(like, Date.now() - 10 * 60_000).all());
  } catch {
    ({ results: rows } = await env.DB.prepare('SELECT id, name FROM rooms ORDER BY last_used_at DESC LIMIT 50').all());
  }
  await Promise.all((rows || []).map((r) => roomStub(env, r.id, r.name)('/drop-account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: username }),
  }).catch(() => {})));
}

// Hand new switches to the rooms people are in now, so a change applies at
// once instead of on the next join. Empty rooms get them when someone joins.
async function pushSwitches(env, raw) {
  let rows = [];
  try {
    ({ results: rows } = await env.DB.prepare('SELECT id, name FROM rooms WHERE active_people > 0 LIMIT 100').all());
  } catch {
    ({ results: rows } = await env.DB.prepare('SELECT id, name FROM rooms WHERE last_used_at > ? LIMIT 50').bind(Date.now() - 6 * 60 * 60_000).all().catch(() => ({ results: [] })));
  }
  await Promise.all((rows || []).map((r) => roomStub(env, r.id, r.name, { 'X-Sang-Switches': raw })('/switches', { method: 'POST' }).catch(() => {})));
}

// The number switches' limits, for the admin page's steppers.
const SWITCH_LIMITS = Object.fromEntries(Object.entries(SCHEMA).filter(([, [type]]) => type === 'integer').map(([k, [, , lim]]) => [k, { min: lim.min, max: lim.max }]));

async function readJson(req) {
  try { return await req.json(); } catch { return null; }
}

function slug(name) {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
}
function newRoomId(name) {
  const tail = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
  return `${slug(name) || 'room'}-${tail}`;
}

// The same answer whether a room is gone or private, so asking doesn't tell.
const NO_ROOM = 'There’s no room by that name, or it’s private';
// A room as this account finds it: whether its owner added them, or they're blocked.
const findRoom = async (env, id, user) => (ROOM_ID.test(id)
  ? env.DB.prepare(`SELECT r.id, r.name, r.owner_id, r.libraries, r.pinned, r.visibility, r.max_people, r.rules, r.active_people, r.active_names, (SELECT u.username FROM users u WHERE u.id = r.owner_id) AS owner_name, ${isAdded('r')} AS added, ${isBlocked('r')} AS blocked FROM rooms r WHERE r.id = ?2`).bind(user?.id ?? 0, id).first()
  : null);
// The people its owner added, and sending out everyone else once it's private.
const addedTo = async (env, room) => (await env.DB.prepare('SELECT u.username FROM room_people rp JOIN users u ON u.id = rp.user_id WHERE rp.room_id = ? ORDER BY rp.added_at, u.username').bind(room.id).all()).results.map((u) => u.username);
const onlyThese = async (env, room, owner) => roomStub(env, room.id, room.name)('/only', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accounts: [owner.username, ...await addedTo(env, room)] }),
});
const blockedFrom = async (env, room) => (await env.DB.prepare('SELECT u.username FROM room_blocks rb JOIN users u ON u.id = rb.user_id WHERE rb.room_id = ? ORDER BY rb.blocked_at, u.username').bind(room.id).all()).results.map((u) => u.username);
const MAX_ADDED = 50;
const MAX_BLOCKED = 200;
// The account with this username, from what someone typed.
const typedName = (v) => String(v ?? '').trim().replace(/^@/, '').toLowerCase().slice(0, 40);
const userNamed = (env, name) => env.DB.prepare('SELECT id, username FROM users WHERE username = ?').bind(name).first();
const nobodyNamed = (name) => json(404, { error: `Nobody here has the username “${name}”` });
// Close a room and everything kept about it.
async function deleteRoom(env, room) {
  await roomStub(env, room.id, room.name)('/close');
  await env.DB.prepare('DELETE FROM room_people WHERE room_id = ?').bind(room.id).run();
  await env.DB.prepare('DELETE FROM room_blocks WHERE room_id = ?').bind(room.id).run();
  await env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(room.id).run();
  await forget(env, 'room', room.id);
}
// Rooms with people in them hear that their libraries changed.
const nudgeRooms = (env) => (rows) => Promise.all(rows.filter((r) => r.active_people > 0)
  .map((r) => roomStub(env, r.id, r.name)('/library', { method: 'POST' }).catch(() => {})));

const roomStub = (env, id, name, extraHeaders = {}) => {
  const stub = env.ROOMS.get(env.ROOMS.idFromName(id));
  return (path, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set('X-Sang-Room', id);
    headers.set('X-Sang-Room-Name', encodeURIComponent(name));
    for (const [k, v] of Object.entries(extraHeaders)) if (v != null) headers.set(k, String(v));
    return stub.fetch(new Request(`https://room${path}`, { ...init, headers }));
  };
};

async function page(env, req, file) {
  const res = await env.ASSETS.fetch(new Request(new URL(file, req.url), { headers: req.headers }));
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-cache');
  return out;
}

async function auth(env, req, action, ctx) {
  if (action.startsWith('invite/') && req.method === 'GET') {
    const code = action.slice('invite/'.length).trim().toLowerCase();
    if (!INVITE_CODE.test(code)) return json(200, { valid: false, reason: 'invalid', error: 'That invite link is not valid.' });
    const row = await env.DB.prepare('SELECT code, expires_at, used_at FROM invites WHERE code = ?').bind(code).first();
    if (!row) return json(200, { valid: false, reason: 'invalid', error: 'That invite link is not valid.' });
    if (row.used_at) return json(200, { valid: false, reason: 'used', error: 'That invite link has already been used.' });
    if (row.expires_at <= Date.now()) return json(200, { valid: false, reason: 'expired', error: 'That invite link has expired.' });
    return json(200, { valid: true });
  }
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  if (action === 'logout') {
    const token = cookies(req)[COOKIE];
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }
  const body = await readJson(req);
  // A sign-in link from the admin. Only this POST uses it up, never opening the
  // page: a chat app's preview opens links too.
  if (action === 'link') {
    const userId = await useLoginLink(env, String(body?.token ?? ''));
    if (!userId) return json(403, { error: 'This sign-in link was already used or has run out. Ask the admin for a new one.' });
    const before = cookies(req)[COOKIE];     // whoever was signed in here before
    if (before) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(before)).run();
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie(await startSession(env, userId)) });
  }
  const username = String(body?.username ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  if (!/^[a-z0-9_.-]{2,24}$/.test(username)) return json(400, { error: 'A username is 2 to 24 letters, numbers, dots, dashes or underscores' });
  if (password.length < 8 || password.length > 200) return json(400, { error: 'A password is 8 characters or more' });
  const ip = req.headers.get('CF-Connecting-IP') || '';

  if (action === 'signup') {
    const hasUsers = await hasAnyUser(env);
    const inviteCode = String(body?.invite ?? '').trim().toLowerCase();
    let claimedInvite = null;
    if (!hasUsers) {
      if (!env.SANG_SETUP_CODE || String(body?.code ?? '') !== env.SANG_SETUP_CODE) {
        return json(403, { error: 'The first account needs the setup code' });
      }
    } else if (inviteCode) {
      if (!INVITE_CODE.test(inviteCode)) return json(403, { error: 'That invite link is not valid' });
      // M2 fix: atomically claim invite before inserting user so parallel sign-ups can't reuse a 1-time code
      claimedInvite = await env.DB.prepare(
        'UPDATE invites SET used_at = ? WHERE code = ? AND used_at IS NULL AND expires_at > ? RETURNING code',
      ).bind(Date.now(), inviteCode, Date.now()).first();
      if (!claimedInvite) {
        return json(403, { error: 'That invite link has expired or was already used' });
      }
    } else {
      const cfg = await getSiteConfig(env);
      if (cfg.signups !== 'open') {
        return json(403, { error: 'Sign-ups are closed. Ask the admin for an invite link.' });
      }
    }

    const h = await hashPassword(password);
    const row = await env.DB.prepare('INSERT INTO users (username, pass_hash, salt, iterations, role, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING RETURNING id')
      .bind(username, h.hash, h.salt, h.iterations, !hasUsers ? 'admin' : 'user', Date.now()).first();
    if (!row) {
      if (claimedInvite) {
        await env.DB.prepare('UPDATE invites SET used_at = NULL WHERE code = ?').bind(claimedInvite.code).run().catch(() => {});
      }
      return json(409, { error: 'That username is taken' });
    }
    hasAdminDb.add(env.DB);
    if (claimedInvite) {
      await env.DB.prepare('UPDATE invites SET used_by = ? WHERE code = ?').bind(row.id, claimedInvite.code).run();
    }
    return json(201, { ok: true }, { 'Set-Cookie': sessionCookie(await startSession(env, row.id)) });
  }

  if (action === 'login') {
    if (Math.random() < 0.01) ctx?.waitUntil?.(cleanupAuth(env).catch(() => {}));
    // Reserve the try before the slow hash, so parallel tries can't get past the limit.
    const wait = await reserveLogin(env, username, ip);
    if (wait > 0) return json(429, { error: `Too many wrong tries: wait ${Math.ceil(wait / 1000)} s` }, { 'Retry-After': String(Math.ceil(wait / 1000)) });
    const user = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first();
    if (!(await checkLogin(password, user))) return json(403, { error: 'Wrong username or password' });
    await loginSucceeded(env, username, ip);
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie(await startSession(env, user.id)) });
  }
  return json(404, { error: 'Not found' });
}

const roomNames = (r) => {
  try { const names = JSON.parse(r.active_names || '[]'); return Array.isArray(names) ? names : []; } catch { return []; }
};
const BAD_MAX = 'A room’s limit is a whole number of people, 2 or more';
const siteMax = async (env) => (await getSiteConfig(env)).switches.maxPeople;
const roomSharing = (user, r) => ({
  visibility: r.visibility,
  mine: r.owner_id === user.id,
  ...(r.owner_id !== user.id && r.owner_name ? { by: r.owner_name } : {}),
});

async function rooms(env, req, user, id, action, ctx) {
  if (!user) return json(401, { error: 'Sign in to use rooms' });
  if (!id) {
    if (req.method === 'GET') {
      // Read live room summaries directly from D1 (0 Durable Object wakeups on Home load!)
      // and prune stale empty ephemeral watches (> 15 min idle).
      const { results: gone } = await env.DB.prepare('DELETE FROM rooms WHERE pinned = 0 AND active_people = 0 AND last_used_at < ? RETURNING id, name')
        .bind(Date.now() - 15 * 60_000).all().catch(() => ({ results: [] }));
      for (const r of gone || []) {
        ctx?.waitUntil?.(roomStub(env, r.id, r.name)('/close').catch(() => {}));
        ctx?.waitUntil?.(forget(env, 'room', r.id).catch(() => {}));
      }
      // Its own rooms, public ones, and unlisted ones it has been in. No
      // fallback to a wider list: if this fails, the page gets an error.
      const { results } = await env.DB.prepare(
        `SELECT r.*, u.username AS owner_name FROM rooms r JOIN users u ON u.id = r.owner_id
         WHERE (r.active_people > 0 OR r.pinned = 1) AND ${listedFor('r', 'room')}
         ORDER BY r.active_people DESC, r.last_used_at DESC LIMIT 30`,
      ).bind(user.id).all();
      const joined = new Set((await env.DB.prepare("SELECT item_id FROM opened WHERE user_id = ? AND kind = 'room'").bind(user.id).all()).results.map((o) => o.item_id));
      const list = results.map((r) => {
        return {
          id: r.id,
          name: r.name,
          locked: false,
          access: true,
          ...roomSharing(user, r),
          joined: joined.has(r.id),
          pinned: r.pinned !== 0,
          maxPeople: r.max_people ?? null,
          people: Number(r.active_people || 0),
          names: roomNames(r),
          watching: r.watching || null,
          thumb: r.watching_thumb || null,
          playing: Boolean(r.playing),
          position: null,
          rate: 1,
          created: r.created_at,
        };
      });
      return json(200, { rooms: list });
    }
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    const body = await readJson(req);
    const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the room a name' });
    if (body?.password) return json(400, { error: 'Rooms here don’t have passwords: accounts control access' });
    const ephemeral = Boolean(body?.ephemeral);
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM rooms WHERE owner_id = ?').bind(user.id).first();
    if (n >= 30) return json(400, { error: 'That’s a lot of rooms: delete one first' });
    const rid = newRoomId(name);
    // Unlisted unless they say otherwise: not on anyone else's pages, open to whoever gets the link.
    const visibility = body?.visibility ?? 'unlisted';
    if (!isLevel(visibility)) return json(400, { error: 'Say who can open it: public, unlisted or private' });
    const maxPeople = newMax(body?.maxPeople, await siteMax(env));
    if (maxPeople === undefined) return json(400, { error: BAD_MAX });
    const libs = Array.isArray(body?.libraries) && body.libraries.length ? await usableLibraries(env, user, body.libraries) : null;
    await env.DB.prepare('INSERT INTO rooms (id, name, owner_id, created_at, last_used_at, libraries, pinned, visibility, max_people) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(rid, name, user.id, Date.now(), Date.now(), libs?.length ? JSON.stringify(libs) : null, ephemeral ? 0 : 1, visibility, maxPeople).run();
    return json(201, { id: rid, name, locked: false, pinned: !ephemeral, visibility, maxPeople });
  }

  const room = await findRoom(env, id, user);
  if (!canOpen(user, room)) return json(404, { error: NO_ROOM });
  if (!action) {
    // Who's inside, from the room itself: the row in D1 can be a few seconds old.
    let names = roomNames(room);
    if (room.active_people > 0) {
      const live = await roomStub(env, room.id, room.name)('/info').then((r) => r.json()).catch(() => null);
      if (Array.isArray(live?.names)) names = [...new Set(live.names)];
    }
    return json(200, {
      id: room.id, name: room.name, locked: false, access: true, ...roomSharing(user, room),
      pinned: room.pinned !== 0, libraries: await roomLibraryIds(env, room, user),
      maxPeople: room.max_people ?? null, people: names.length, names,
      canEdit: user.id === room.owner_id || user.role === 'admin',
      ...(user.id === room.owner_id || user.role === 'admin' ? { rules: readRules(room.rules), site: siteRules((await getSiteConfig(env)).switches) } : {}),
      ...(user.id === room.owner_id ? { added: await addedTo(env, room) } : {}),
      ...(user.id === room.owner_id || user.role === 'admin' ? { blocked: await blockedFrom(env, room) } : {}),
    });
  }
  // Its name, how many people it holds (null: only the site's limit) and its own
  // rules, within the admin's switches (only those given change).
  if (action === 'edit') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (user.id !== room.owner_id && user.role !== 'admin') return json(403, { error: 'Only whoever made the room can change it' });
    const body = await readJson(req);
    const name = body?.name === undefined ? room.name : String(body.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the room a name' });
    const maxPeople = body?.maxPeople === undefined ? room.max_people ?? null : cleanMax(body.maxPeople, await siteMax(env));
    if (maxPeople === undefined) return json(400, { error: BAD_MAX });
    const changes = body?.rules === undefined ? null : cleanRules(body.rules, (await getSiteConfig(env)).switches);
    if (changes === undefined) return json(400, { error: BAD_RULES });
    await env.DB.prepare('UPDATE rooms SET name = ?, max_people = ? WHERE id = ?').bind(name, maxPeople, room.id).run();
    // Merged in the database, so two changes at once both count.
    const kept = changes && await env.DB.prepare("UPDATE rooms SET rules = json_patch(COALESCE(rules, '{}'), ?) WHERE id = ? RETURNING rules").bind(JSON.stringify(changes), room.id).first();
    const rules = kept ? readRules(kept.rules) : undefined;
    // The people in it see it at once. `over`: more are in it than the new limit; they stay.
    const live = await roomStub(env, room.id, room.name)('/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, maxPeople, rules }) })
      .then((r) => r.json()).catch(() => ({}));
    const people = Number(live.people) || 0;
    return json(200, { ok: true, id: room.id, name, maxPeople, rules: rules ?? readRules(room.rules), people, over: Boolean(maxPeople && people > maxPeople) });
  }
  if (action === 'visibility') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (user.id !== room.owner_id) return json(403, { error: 'Only whoever made the room chooses who can open it' });
    const level = (await readJson(req))?.visibility;
    if (!isLevel(level)) return json(400, { error: 'Say who can open it: public, unlisted or private' });
    await env.DB.prepare('UPDATE rooms SET visibility = ? WHERE id = ?').bind(level, room.id).run();
    // Private now: whoever else is inside leaves at once, not on their next
    // visit. The people the owner added stay.
    if (level === 'private') await onlyThese(env, room, user);
    return json(200, { ok: true, visibility: level });
  }
  // The owner adds someone by username, or takes them off: {add} or {remove}.
  if (action === 'people') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (user.id !== room.owner_id) return json(403, { error: 'Only whoever made the room adds people to it' });
    const body = await readJson(req);
    const adding = typeof body?.add === 'string';
    const name = typedName(adding ? body.add : body?.remove);
    if (!name) return json(400, { error: 'Type a username' });
    const who = await userNamed(env, name);
    if (!who) return nobodyNamed(name);
    if (adding) {
      if (who.id === user.id) return json(400, { error: 'That’s you: the room is already yours' });
      if ((await blockedFrom(env, room)).includes(who.username)) return json(400, { error: `${who.username} is blocked here. Unblock them first` });
      if ((await addedTo(env, room)).length >= MAX_ADDED) return json(400, { error: `A room can have ${MAX_ADDED} people added` });
      await env.DB.prepare('INSERT INTO room_people (room_id, user_id, added_at) VALUES (?, ?, ?) ON CONFLICT(room_id, user_id) DO NOTHING').bind(room.id, who.id, Date.now()).run();
    } else {
      await env.DB.prepare('DELETE FROM room_people WHERE room_id = ? AND user_id = ?').bind(room.id, who.id).run();
      // Off their pages too. With the link they can still open a room that isn't private.
      await forget(env, 'room', room.id, who);
      if (room.visibility === 'private') await onlyThese(env, room, user);
    }
    return json(200, { ok: true, added: await addedTo(env, room) });
  }
  // The owner (or the admin) blocks someone by username, or unblocks them: {add}
  // or {remove}. Blocked, they're out at once and can't open or see the room at
  // any level, by its link or by being added.
  if (action === 'blocks') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (user.id !== room.owner_id && user.role !== 'admin') return json(403, { error: 'Only whoever made the room can block people from it' });
    const body = await readJson(req);
    const adding = typeof body?.add === 'string';
    const name = typedName(adding ? body.add : body?.remove);
    if (!name) return json(400, { error: 'Type a username' });
    const who = await userNamed(env, name);
    if (!who) return nobodyNamed(name);
    if (adding) {
      if (who.id === user.id) return json(400, { error: 'That’s you' });
      if (who.id === room.owner_id) return json(400, { error: 'They made this room, so they can’t be blocked from it' });
      if ((await blockedFrom(env, room)).length >= MAX_BLOCKED) return json(400, { error: `A room can have ${MAX_BLOCKED} people blocked` });
      await env.DB.prepare('INSERT INTO room_blocks (room_id, user_id, blocked_at) VALUES (?, ?, ?) ON CONFLICT(room_id, user_id) DO NOTHING').bind(room.id, who.id, Date.now()).run();
      await env.DB.prepare('DELETE FROM room_people WHERE room_id = ? AND user_id = ?').bind(room.id, who.id).run();
      await forget(env, 'room', room.id, who);
      await roomStub(env, room.id, room.name)('/block', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: who.username }) });
    } else {
      await env.DB.prepare('DELETE FROM room_blocks WHERE room_id = ? AND user_id = ?').bind(room.id, who.id).run();
    }
    return json(200, { ok: true, blocked: await blockedFrom(env, room) });
  }
  if (action === 'pin') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (user.id !== room.owner_id && user.role !== 'admin') return json(403, { error: 'Only whoever made the room can pin or unpin it' });
    const body = await readJson(req);
    const nextPinned = body?.pinned === false ? 0 : 1;
    await env.DB.prepare('UPDATE rooms SET pinned = ? WHERE id = ?').bind(nextPinned, room.id).run().catch(() => {});
    return json(200, { ok: true, pinned: Boolean(nextPinned) });
  }
  if (action === 'libraries') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (user.id !== room.owner_id) return json(403, { error: 'Only whoever made the room chooses its playlists' });
    const body = await readJson(req);
    const want = body?.libraries;
    if (want !== null && !Array.isArray(want)) return json(400, { error: 'Say which playlists (a list), or null for each person’s own' });
    const ids = want ? await usableLibraries(env, user, want) : null;
    await env.DB.prepare('UPDATE rooms SET libraries = ? WHERE id = ?').bind(ids ? JSON.stringify(ids) : null, room.id).run();
    await roomStub(env, room.id, room.name)('/library', { method: 'POST' }).catch(() => {});
    return json(200, { ok: true, libraries: ids });
  }
  if (action === 'join' || action === 'leave') return json(200, { ok: true });
  if (action === 'password') return json(400, { error: 'Rooms here don’t have passwords: accounts control access' });
  if (action === 'upload') return json(403, { error: 'Playing from a phone needs a PC running Sang' });
  if (action === 'delete') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (user.id !== room.owner_id && user.role !== 'admin') return json(403, { error: 'Only whoever made the room can delete it' });
    await deleteRoom(env, room);
    return json(200, { ok: true });
  }
  return json(404, { error: 'Not found' });
}

// The admin page lists every room, to close one when needed. A room the admin
// couldn't open anyway shows only its level, whose it is and how many are in
// it, under a handle that isn't its link: no name, people or film.
const ROOM_HANDLE = /^~(\d{1,15})-([0-9a-z]{1,12})$/;
const roomHandle = (r) => `~${r.rid}-${Number(r.created_at).toString(36)}`;
async function adminRooms(env, user) {
  const { results } = await env.DB.prepare(
    `SELECT r.rowid AS rid, r.*, u.username AS owner_name, ${listedFor('r', 'room')} AS listed FROM rooms r JOIN users u ON u.id = r.owner_id ORDER BY r.last_used_at DESC LIMIT 30`,
  ).bind(user.id).all();
  return Promise.all(results.map(async (r) => {
    const about = { visibility: r.visibility, by: r.owner_name };
    const empty = { people: 0, names: [], members: [], watching: null, playing: false, position: null };
    let live = {};
    try { live = await (await roomStub(env, r.id, r.name)('/info')).json(); } catch { /* asleep */ }
    if (!r.listed) return { ...empty, ...about, id: roomHandle(r), name: r.visibility === 'private' ? 'Private room' : 'Unlisted room', concealed: true, people: Number(live.people) || 0 };
    return { ...empty, ...live, ...about, id: r.id, name: r.name, concealed: false };
  }));
}

// Admin-only management API (/api/admin/*). Strictly enforced on the server.
async function adminApi(env, req, user, segs) {
  if (!user) return json(401, { error: 'Sign in first' });
  if (user.role !== 'admin') return json(403, { error: 'Admin only' });
  const [section, target, sub] = segs;

  if (section === 'storage') return storageApi(env, req, user, target, sub);

  if (section === 'overview' && !target && req.method === 'GET') {
    const cfg = await getSiteConfig(env);
    const { results: users } = await env.DB.prepare(
      'SELECT u.id, u.username, u.role, u.trusted, u.created_at, (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions FROM users u ORDER BY u.id',
    ).bind(Date.now()).all();
    let invites = [];
    try {
      const r = await env.DB.prepare('SELECT code, created_at, expires_at, used_at FROM invites WHERE used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 20').bind(Date.now()).all();
      invites = r.results || [];
    } catch { /* before migration */ }
    const liveRooms = await adminRooms(env, user);
    const { libraries, media } = await mediaCounts(env);
    return json(200, {
      users: users.map((u) => ({ ...u, trusted: u.role === 'admin' || Boolean(u.trusted) })), invites, rooms: liveRooms, copies: copiesOn(env), libraries, media,
      signups: cfg.signups, switches: cfg.switches, limits: SWITCH_LIMITS,
      driveKey: Boolean(env.SANG_DRIVE_KEY),
    });
  }

  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });

  if (section === 'users') {
    if (!target) {
      const body = await readJson(req);
      const username = String(body?.username ?? '').trim().toLowerCase();
      const password = String(body?.password ?? '');
      const role = body?.role === 'admin' ? 'admin' : 'user';
      if (!/^[a-z0-9_.-]{2,24}$/.test(username)) return json(400, { error: 'A username is 2 to 24 letters, numbers, dots, dashes or underscores' });
      if (password.length < 8 || password.length > 200) return json(400, { error: 'A password is 8 characters or more' });
      const h = await hashPassword(password);
      const row = await env.DB.prepare('INSERT INTO users (username, pass_hash, salt, iterations, role, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING RETURNING id')
        .bind(username, h.hash, h.salt, h.iterations, role, Date.now()).first();
      if (!row) return json(409, { error: 'That username is taken' });
      return json(201, { ok: true, id: row.id, username, role });
    }
    const uid = Number(target);
    if (!Number.isInteger(uid) || uid <= 0) return json(400, { error: 'Invalid user id' });
    // A link that signs them in once, for a day. Not for an admin: whoever got hold of it would run Sang.
    if (sub === 'login-link') {
      const who = await env.DB.prepare('SELECT id, role FROM users WHERE id = ?').bind(uid).first();
      if (!who) return json(404, { error: 'That account is gone' });
      if (who.role === 'admin') return json(400, { error: 'An admin signs in with their password' });
      const { token, expiresAt } = await newLoginLink(env, who.id);
      const base = (env.SANG_PUBLIC_URL || new URL(req.url).origin).replace(/\/$/, '');
      // After the #, so it's never sent with the page's address or kept in a log.
      return json(201, { url: `${base}/signin#${token}`, expires_at: expiresAt });
    }
    if (sub === 'revoke') {
      const target = await env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(uid).first();
      await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid).run();
      await env.DB.prepare('DELETE FROM login_links WHERE user_id = ?').bind(uid).run();    // links not used yet
      await env.DB.prepare('DELETE FROM cast_links WHERE user_id = ?').bind(uid).run();     // and what their TVs play
      if (target) await dropAccountEverywhere(env, target.username);
      return json(200, { ok: true });
    }
    // Copies of films made for someone trusted stay a week, not a day.
    if (sub === 'trust') {
      await setTrusted(env, uid, (await readJson(req))?.trusted === true);
      return json(200, { ok: true });
    }
    if (sub === 'delete') {
      if (uid === user.id) return json(400, { error: 'You can’t delete your own account' });
      const target = await env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(uid).first();
      const { results: owned } = await env.DB.prepare('SELECT id, name FROM rooms WHERE owner_id = ?').bind(uid).all();
      await deleteUserAudioFiles(env, uid);
      await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid).run();
      await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(uid).run();
      // Their rooms went with them (ON DELETE CASCADE): close those rooms too.
      await Promise.all((owned || []).map((r) => roomStub(env, r.id, r.name)('/close').catch(() => {})));
      if (target) await dropAccountEverywhere(env, target.username);
      return json(200, { ok: true });
    }
  }

  if (section === 'invites') {
    if (!target) {
      const code = newToken().slice(0, 20);
      const now = Date.now();
      const expiresAt = now + INVITE_TTL_MS;
      await env.DB.prepare('INSERT INTO invites (code, created_by, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(code, user.id, now, expiresAt).run();
      const base = (env.SANG_PUBLIC_URL || new URL(req.url).origin).replace(/\/$/, '');
      return json(201, { code, url: `${base}/invite/${code}`, expires_at: expiresAt });
    }
    if (sub === 'delete' && INVITE_CODE.test(target)) {
      await env.DB.prepare('DELETE FROM invites WHERE code = ?').bind(target).run();
      return json(200, { ok: true });
    }
  }

  if (section === 'settings' && !target) {
    const body = await readJson(req);
    const cfg = await getSiteConfig(env);
    if (body?.signups !== undefined) {
      if (body.signups !== 'open' && body.signups !== 'closed') return json(400, { error: 'signups must be open or closed' });
      await env.DB.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .bind('signups', body.signups).run();
    }
    if (body?.switches && typeof body.switches === 'object') {
      const next = { ...cfg.switches };
      for (const [k, v] of Object.entries(body.switches)) {
        if (!(k in SCHEMA)) return json(400, { error: `Unknown switch: ${k}` });
        try { next[k] = checkValue(k, v); } catch (err) { return json(400, { error: err.message }); }
      }
      next.uploads = false;
      await env.DB.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .bind('switches', JSON.stringify(next)).run();
      if (JSON.stringify(next) !== cfg.rawSwitches) await pushSwitches(env, JSON.stringify(next));
    }
    const updated = await getSiteConfig(env);
    return json(200, { ok: true, signups: updated.signups, switches: updated.switches });
  }

  // Close any room: by its id, or by the handle of one whose id isn't shown.
  if (section === 'rooms' && target && sub === 'close') {
    const [, rid, made] = ROOM_HANDLE.exec(decodeURIComponent(target)) || [];
    const room = rid
      ? await env.DB.prepare('SELECT id, name FROM rooms WHERE rowid = ? AND created_at = ?').bind(Number(rid), parseInt(made, 36)).first()
      : await findRoom(env, target, user).then((r) => (canOpen(user, r) ? r : null));
    if (!room) return json(404, { error: NO_ROOM });
    await deleteRoom(env, room);
    return json(200, { ok: true });
  }
  if (section === 'rooms' && target && sub === 'kick') {
    const room = await findRoom(env, target, user);
    if (!canOpen(user, room)) return json(404, { error: NO_ROOM });
    const body = await readJson(req);
    const res = await roomStub(env, room.id, room.name)('/kick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: body?.id, minutes: body?.minutes ?? 10 }),
    });
    return json(res.status, await res.json().catch(() => ({ ok: res.ok })));
  }

  return json(404, { error: 'Not found' });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    // The converter's own errand: no account, a word good for one job.
    if (p.startsWith('/api/copy-work/')) return copyWork(env, req, p.split('/').slice(3));
    if (p.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (!sameOrigin(req, url, env)) return json(403, { error: 'Not from this site' });
      const isAudioUpload = req.method === 'POST' && /^\/api\/media\/[^/]+\/audio\/?$/.test(p);
      const isAudioDelete = req.method === 'DELETE' && /^\/api\/media\/[^/]+\/audio\/[^/]+\/?$/.test(p);
      // (Logout reads no body; the old page sends it bare. Binary audio upload & DELETE send no JSON body. The Origin check covers them.)
      if (p !== '/api/auth/logout' && !isAudioUpload && !isAudioDelete && !isJson(req)) return json(415, { error: 'Send JSON (Content-Type: application/json)' });
    }
    const user = await currentUser(env, req);

    if (p === '/api/cast' || p.startsWith('/api/cast/')) return castApi(env, ctx, req, user, p.split('/').slice(3));
    if (p.startsWith('/api/zip/')) return serveZip(env, req, user, p.split('/').slice(3));
    if (p.startsWith('/copies/')) return serveCopy(env, ctx, req, user, p.split('/').slice(2), url);
    if (p.startsWith('/api/auth/')) return auth(env, req, p.slice('/api/auth/'.length), ctx);
    if (p === '/api/ice') return iceApi(env, user);
    if (p === '/api/me') {
      const cfg = await getSiteConfig(env);
      const hasUsers = await hasAnyUser(env);
      return json(200, {
        hosted: true,
        accountOnly: true,
        first: !hasUsers,
        user: user ? { name: user.username, admin: user.role === 'admin' } : null,
        signups: cfg.signups === 'open',
        maxPeople: cfg.switches.maxPeople,
        copies: copiesOn(env),
        audioUpload: audioStorageOn(env),
      });
    }
    if (p.startsWith('/api/copies')) return copiesApi(env, req, user, p.split('/').slice(3).filter(Boolean), (link, look) => checkLink(link, plainHttp(env), look || undefined));
    if (p.startsWith('/api/admin/')) {
      return adminApi(env, req, user, p.slice('/api/admin/'.length).split('/').filter(Boolean));
    }
    if (p.startsWith('/api/rooms')) {
      const [, , , id, action, extra] = p.split('/');
      if (extra !== undefined) return json(404, { error: 'Not found' });
      return rooms(env, req, user, id, action, ctx);
    }
    if (p === '/api/progress') {
      if (!user) return json(401, { error: 'Sign in first' });
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await readJson(req);
      const mediaKey = String(body?.movie ?? '').trim().slice(0, MAX_KEY);
      const title = String(body?.title ?? '').trim().slice(0, 140) || mediaKey;
      const pos = Math.max(0, Math.floor(Number(body?.pos) || 0));
      const dur = Number.isFinite(body?.duration) && Number(body.duration) > 0 ? Math.floor(Number(body.duration)) : null;
      // `at` puts a removed entry back where it was (Undo); never in the future.
      const at = Number(body?.at) > 0 ? Math.min(Date.now(), Math.floor(Number(body.at))) : Date.now();
      if (!mediaKey || mediaKey.startsWith('p2p:')) return json(200, { ok: true });
      // The first time they watch it, it goes in their Library too.
      const [, site, ref] = /^(yt|drive):(.+)$/.exec(mediaKey) || [];
      const before = site && await env.DB.prepare('SELECT 1 FROM watch_progress WHERE user_id = ? AND media_key = ?').bind(user.id, mediaKey).first().catch(() => true);
      if (site && !before) await keepWatched(env, user.id, { kind: site === 'yt' ? 'youtube' : 'drive_file', ref, title }).catch((err) => console.error(err));
      await env.DB.prepare(
        'INSERT INTO watch_progress (user_id, media_key, title, position, duration, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, media_key) DO UPDATE SET title = excluded.title, position = excluded.position, duration = COALESCE(excluded.duration, watch_progress.duration), updated_at = excluded.updated_at WHERE excluded.updated_at >= watch_progress.updated_at',
      ).bind(user.id, mediaKey, title, pos, dur, at).run().catch(() => {});
      return json(200, { ok: true });
    }
    // Take one video off your own Continue watching. Only your place in it goes:
    // the item in your Library and everyone else's progress stay as they are.
    if (p === '/api/progress/forget') {
      if (!user) return json(401, { error: 'Sign in first' });
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const mediaKey = String((await readJson(req))?.movie ?? '').trim().slice(0, MAX_KEY);
      if (!mediaKey) return json(400, { error: 'Which video?' });
      await env.DB.prepare('DELETE FROM watch_progress WHERE user_id = ? AND media_key = ?').bind(user.id, mediaKey).run();
      return json(200, { ok: true });
    }
    // Mark many videos as watched, or as not: { videos: [{ movie, title? }], watched }.
    // Your own marks only. One never played gets a mark that isn't in the history
    // (updated_at 0); playing it later writes over that.
    if (p === '/api/progress/watched') {
      if (!user) return json(401, { error: 'Sign in first' });
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await readJson(req);
      const list = (Array.isArray(body?.videos) ? body.videos : []).slice(0, 2000)
        .map((v) => ({ key: String(v?.movie ?? '').trim().slice(0, MAX_KEY), title: String(v?.title ?? '').trim().slice(0, 140) }))
        .filter((v) => /^(yt|drive|url):./.test(v.key));
      if (!list.length || typeof body.watched !== 'boolean') return json(400, { error: 'Which videos?' });
      const rows = JSON.stringify(list);
      if (body.watched) {
        await env.DB.prepare(`INSERT INTO watch_progress (user_id, media_key, title, position, duration, updated_at)
          SELECT ?1, json_extract(j.value, '$.key'), json_extract(j.value, '$.title'), 1, 1, 0 FROM json_each(?2) j WHERE true
          ON CONFLICT(user_id, media_key) DO UPDATE SET position = COALESCE(watch_progress.duration, 1), duration = COALESCE(watch_progress.duration, 1)`).bind(user.id, rows).run();
      } else {
        const these = "media_key IN (SELECT json_extract(value, '$.key') FROM json_each(?2))";
        await env.DB.prepare(`DELETE FROM watch_progress WHERE user_id = ?1 AND updated_at = 0 AND ${these}`).bind(user.id, rows).run();
        await env.DB.prepare(`UPDATE watch_progress SET position = 0 WHERE user_id = ?1 AND ${these}`).bind(user.id, rows).run();
      }
      return json(200, { ok: true });
    }
    // What a room would load for one Drive film (src, size, version), so a
    // device can download it ahead into Saved.
    if (p === '/api/film') {
      if (!user) return json(401, { error: 'Sign in first' });
      const key = String(url.searchParams.get('movie') || '');
      const m = /^drive:([\w-]{20,})$/.exec(key);
      if (!m || !env.SANG_DRIVE_KEY || !(await canSeeDriveFilm(env, user, m[1]))) return json(404, { error: 'That can’t be downloaded' });
      try {
        const file = await lookUpDrive(m[1], env.SANG_DRIVE_KEY, `${env.SANG_PUBLIC_URL || 'https://localhost'}/`, env.SANG_DRIVE_API || undefined);
        const media = driveMedia(m[1], file, env.SANG_DRIVE_KEY);
        if (!media.size) return json(404, { error: 'That can’t be downloaded' });
        return json(200, { media: { src: media.src, size: media.size, version: media.version, type: media.type, prepare: Boolean(media.prepare), title: media.title } });
      } catch (err) {
        return json(400, { error: err?.message || 'Drive refused' });
      }
    }
    if (p === '/api/play') return playApi(env, req, user);
    if (p === '/api/movies') {
      if (!user) return json(401, { error: 'Sign in to browse films' });
      let room = null;
      const rid = url.searchParams.get('room');
      if (rid) {
        room = await findRoom(env, rid, user);
        if (!canOpen(user, room)) return json(404, { error: NO_ROOM });
      }
      const found = await libraryMovies(env, ctx, user, { room, library: url.searchParams.get('library') });
      let recent = [];
      // How far they got in every video they have watched: { key: [seconds, length] }.
      const progress = {};
      try {
        const r = await env.DB.prepare(
          'SELECT media_key AS movie, title, position AS pos, duration, updated_at AS at FROM watch_progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5000',
        ).bind(user.id).all();
        const rows = r.results || [];
        recent = rows.filter((r) => r.at > 0).slice(0, 20);     // at 0: only marked as watched
        for (const row of rows) if (row.duration > 0) progress[row.movie] = [row.pos, row.duration];
      } catch { /* before migration 0004 */ }
      return json(200, {
        hosted: true, dir: '', folders: [], recent, progress, ...found,
        ...(room ? { roomLibraries: await roomLibraryIds(env, room, user), canManage: user.id === room.owner_id } : { canManage: true }),
      });
    }
    if (p === '/api/video') return videoApi(env, req, user, url);
    if (p.startsWith('/api/media')) {
      const [, , , id, action, sub1, sub2, extra] = p.split('/');
      if (action === 'audio') {
        if (extra !== undefined) return json(404, { error: 'Not found' });
        return audioApi(env, req, user, id, sub1, sub2, url, {
          ensureOwnedMedia,
          canRoomStream: async (rid, trackId) => {
            if (!ROOM_ID.test(rid)) return false;
            const room = await findRoom(env, rid, user);
            if (!canOpen(user, room)) return false;
            const res = await roomStub(env, room.id, room.name)(`/has-audio?track=${encodeURIComponent(trackId)}`).catch(() => null);
            const data = res && res.ok ? await res.json().catch(() => null) : null;
            return Boolean(data?.ok);
          },
        });
      }
      if (sub1 !== undefined) return json(404, { error: 'Not found' });
      return mediaApi(env, req, user, id, action);
    }
    if (p.startsWith('/api/libraries')) {
      const [, , , id, action, extra] = p.split('/');
      if (extra !== undefined) return json(404, { error: 'Not found' });
      return librariesApi(env, req, user, id, action, nudgeRooms(env));
    }
    if (p === '/api/open') return openByLink(env, req, user);
    if (p.startsWith('/api/')) return json(404, { error: 'Not on the hosted Sang' });

    if (p === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') {
        return user ? new Response('Not found', { status: 404 }) : new Response('Sign in to join a room', { status: 401 });
      }
      if (!sameOrigin(req, url, env)) return refuseSocket(4403, 'Not from this site');
      if (!user) return refuseSocket(4401, 'Sign in to join a room');
      const id = url.searchParams.get('room') || '';
      const room = await findRoom(env, id, user);
      if (!canOpen(user, room)) return refuseSocket(4404, NO_ROOM);
      const cfg = await getSiteConfig(env);
      // They came by its link (or a public list): it stays on their Home now.
      if (room.owner_id !== user.id) await remember(env, user, 'room', room.id);
      await env.DB.prepare('UPDATE rooms SET last_used_at = ? WHERE id = ?').bind(Date.now(), id).run();
      return roomStub(env, room.id, room.name, {
        'X-Sang-User': user.username,
        'X-Sang-Switches': cfg.rawSwitches,
        'X-Sang-Room-Max': room.max_people || 0,
        'X-Sang-Room-Rules': JSON.stringify(readRules(room.rules)),
      })('/ws', { headers: req.headers });
    }

    if (p === '/share') {
      const q = new URLSearchParams();
      for (const k of ['title', 'text', 'url']) if (url.searchParams.get(k)) q.set(k, url.searchParams.get(k));
      return Response.redirect(new URL('/?' + new URLSearchParams({ share: q.toString() }), url), 303);
    }
    if (p.startsWith('/invite/') || p === '/signin') {
      return page(env, req, '/index.html');
    }
    if (p === '/login') {
      if (user) return Response.redirect(new URL('/', url), 303);
      return page(env, req, '/index.html');
    }
    if (p === '/' || p === '/library' || p === '/libraries' || /^\/rooms(\/[a-z0-9-]+)?\/?$/.test(p) || /^\/playlist\/[a-z0-9-]+\/?$/.test(p) || /^\/video\/[A-Za-z0-9_~-]+\/?$/.test(p) || p === '/saved' || p === '/admin' || p === '/admin/storage' || p === '/settings' || p === '/solo' || /^\/r\/[a-z0-9-]+\/?$/.test(p) || /^\/l\/[a-f0-9]+\/?$/.test(p)) {
      if (!user) {
        const next = p === '/' ? '' : `?next=${encodeURIComponent(p + url.search)}`;
        return Response.redirect(new URL(`/login${next}`, url), 303);
      }
      return page(env, req, '/index.html');
    }
    return env.ASSETS.fetch(req);
  },
  // Every hour (wrangler's cron): copies past their time go, and once a night
  // so does whatever nobody needs.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tidyCopies(env, { all: new Date(event.scheduledTime).getUTCHours() === 21 }).catch((err) => console.error(err)));
  },
};
