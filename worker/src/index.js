// Sang, hosted: the same page as the PC's Sang, served by a Cloudflare Worker,
// with each room in a Durable Object (./room.js) and accounts in D1.
//
// - Signed-in people see the rooms and make new ones.
// - Anyone with a room's link can join it with just a name: the link is the
//   invite (room ids end in random letters, and only signed-in people see the list).
// - Films come from links (Drive, YouTube, direct) and from libraries of shared
//   Drive folders (./libraries.js); nothing streams through here.
//
// Bindings (see wrangler.example.jsonc): DB (D1), ROOMS (the Room class),
// ASSETS (Sang's public/ folder). Settings: SANG_PUBLIC_URL, SANG_SWITCHES,
// SANG_SIGNUPS ("open" or "closed"). Secrets: SANG_DRIVE_KEY, SANG_SETUP_CODE.
import { Room } from './room.js';
import { currentUser, startSession, hashPassword, checkPassword, sha256, cookies, sessionCookie, COOKIE, loginWait, loginFailed, loginOk } from './auth.js';
import { LOGIN_PAGE } from './pages.js';
import { librariesApi, libraryMovies, roomLibraries } from './libraries.js';

export { Room };

const json = (status, body, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const ROOM_ID = /^[a-z0-9-]{1,60}$/;

async function readJson(req) {
  try { return await req.json(); } catch { return null; }
}

function slug(name) {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
}
// The invite is the link, so the id ends in letters nobody could guess.
function newRoomId(name) {
  const tail = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
  return `${slug(name) || 'room'}-${tail}`;
}

const roomStub = (env, id, name) => {
  const stub = env.ROOMS.get(env.ROOMS.idFromName(id));
  return (path, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set('X-Sang-Room', id);
    headers.set('X-Sang-Room-Name', encodeURIComponent(name));
    return stub.fetch(new Request(`https://room${path}`, { ...init, headers }));
  };
};

async function page(env, req, file) {
  const res = await env.ASSETS.fetch(new Request(new URL(file, req.url), { headers: req.headers }));
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-cache');
  return out;
}

async function auth(env, req, action) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  if (action === 'logout') {
    const token = cookies(req)[COOKIE];
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }
  const body = await readJson(req);
  const username = String(body?.username ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  if (!/^[a-z0-9_.-]{2,24}$/.test(username)) return json(400, { error: 'A username is 2 to 24 letters, numbers, dots, dashes or underscores' });
  if (password.length < 8 || password.length > 200) return json(400, { error: 'A password is 8 characters or more' });
  const ip = req.headers.get('CF-Connecting-IP') || '';

  if (action === 'signup') {
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    // The first account is the admin, and needs the setup code. After that,
    // sign-ups are open only if SANG_SIGNUPS is "open".
    if (n === 0) {
      if (!env.SANG_SETUP_CODE || String(body?.code ?? '') !== env.SANG_SETUP_CODE) return json(403, { error: 'The first account needs the setup code' });
    } else if (env.SANG_SIGNUPS !== 'open') {
      return json(403, { error: 'Sign-ups are closed. Ask whoever runs this Sang for an account, or join a room from its link.' });
    }
    const h = await hashPassword(password);
    const row = await env.DB.prepare('INSERT INTO users (username, pass_hash, salt, iterations, role, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING RETURNING id')
      .bind(username, h.hash, h.salt, h.iterations, n === 0 ? 'admin' : 'user', Date.now()).first();
    if (!row) return json(409, { error: 'That username is taken' });
    return json(201, { ok: true }, { 'Set-Cookie': sessionCookie(await startSession(env, row.id)) });
  }

  if (action === 'login') {
    const keys = [`u:${username}`, `ip:${ip}`];
    const wait = await loginWait(env, keys);
    if (wait > 0) return json(429, { error: `Too many wrong tries: wait ${Math.ceil(wait / 1000)} s` }, { 'Retry-After': String(Math.ceil(wait / 1000)) });
    const user = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first();
    if (!user || !(await checkPassword(password, user))) {
      await loginFailed(env, keys);
      return json(403, { error: 'Wrong username or password' });
    }
    await loginOk(env, keys);
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie(await startSession(env, user.id)) });
  }
  return json(404, { error: 'Not found' });
}

async function rooms(env, req, user, id, action) {
  if (!id) {
    if (!user) return json(401, { error: 'Sign in to see the rooms' });
    if (req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, name, created_at, libraries FROM rooms ORDER BY last_used_at DESC LIMIT 30').all();
      const list = await Promise.all(results.map(async (r) => {
        let live = {};
        try { live = await (await roomStub(env, r.id, r.name)('/info')).json(); } catch { /* asleep */ }
        return { id: r.id, name: r.name, locked: false, access: true, people: 0, names: [], watching: null, playing: false, position: null, rate: 1, ...live, created: r.created_at, libraries: roomLibraries(r) };
      }));
      list.sort((a, b) => b.people - a.people);
      return json(200, { rooms: list });
    }
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    const body = await readJson(req);
    const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return json(400, { error: 'Give the room a name' });
    if (body?.password) return json(400, { error: 'Rooms here don’t have passwords: the link is the invite' });
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM rooms WHERE owner_id = ?').bind(user.id).first();
    if (n >= 30) return json(400, { error: 'That’s a lot of rooms: delete one first' });
    const rid = newRoomId(name);
    let libs = null;
    if (Array.isArray(body?.libraries) && body.libraries.length) {
      const { results: have } = await env.DB.prepare('SELECT id FROM libraries').all();
      libs = body.libraries.filter((l) => have.some((h) => h.id === l));
    }
    await env.DB.prepare('INSERT INTO rooms (id, name, owner_id, created_at, last_used_at, libraries) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(rid, name, user.id, Date.now(), Date.now(), libs?.length ? JSON.stringify(libs) : null).run();
    return json(201, { id: rid, name, locked: false });
  }

  if (!ROOM_ID.test(id)) return json(404, { error: 'There’s no room by that name' });
  const room = await env.DB.prepare('SELECT id, name, owner_id, libraries FROM rooms WHERE id = ?').bind(id).first();
  if (!room) return json(404, { error: 'There’s no room by that name any more' });
  if (!action) return json(200, { id: room.id, name: room.name, locked: false, access: true, libraries: roomLibraries(room) });
  // Which libraries the room's films come from (null: all): whoever made the room, or the admin.
  if (action === 'libraries') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (!user || (user.id !== room.owner_id && user.role !== 'admin')) return json(403, { error: 'Only whoever made the room chooses its libraries' });
    const body = await readJson(req);
    const want = body?.libraries;
    if (want !== null && !Array.isArray(want)) return json(400, { error: 'Say which libraries (a list), or null for all' });
    const { results: have } = await env.DB.prepare('SELECT id FROM libraries').all();
    const ids = want ? [...new Set(want)].filter((l) => have.some((h) => h.id === l)) : null;
    await env.DB.prepare('UPDATE rooms SET libraries = ? WHERE id = ?').bind(ids?.length ? JSON.stringify(ids) : null, room.id).run();
    await roomStub(env, room.id, room.name)('/library', { method: 'POST' }).catch(() => {});
    return json(200, { ok: true, libraries: ids?.length ? ids : null });
  }
  if (action === 'join' || action === 'leave') return json(200, { ok: true });
  if (action === 'password') return json(400, { error: 'Rooms here don’t have passwords: the link is the invite' });
  if (action === 'upload') return json(403, { error: 'Playing from a phone needs a PC running Sang' });
  if (action === 'delete') {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    if (!user || (user.id !== room.owner_id && user.role !== 'admin')) return json(403, { error: 'Only whoever made the room can delete it' });
    await roomStub(env, room.id, room.name)('/close');
    await env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(room.id).run();
    return json(200, { ok: true });
  }
  return json(404, { error: 'Not found' });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const user = await currentUser(env, req);

    if (p.startsWith('/api/auth/')) return auth(env, req, p.slice('/api/auth/'.length));
    if (p === '/api/me') {
      return json(200, { hosted: true, user: user ? { name: user.username, admin: user.role === 'admin' } : null, signups: env.SANG_SIGNUPS === 'open' });
    }
    if (p.startsWith('/api/rooms')) {
      const [, , , id, action, extra] = p.split('/');
      if (extra !== undefined) return json(404, { error: 'Not found' });
      return rooms(env, req, user, id, action);
    }
    // Libraries of shared Drive folders: a room's (anyone with its link), or all (signed in).
    if (p === '/api/movies') {
      let only = null, room = null;
      const rid = url.searchParams.get('room');
      if (rid) {
        room = ROOM_ID.test(rid) ? await env.DB.prepare('SELECT id, owner_id, libraries FROM rooms WHERE id = ?').bind(rid).first() : null;
        if (!room) return json(404, { error: 'There’s no room by that name any more' });
        only = roomLibraries(room);
      } else if (!user) {
        return json(200, { hosted: true, dir: '', folders: [], libraries: [], movies: [], recent: [] });
      }
      if (url.searchParams.get('library')) only = [url.searchParams.get('library')];
      const found = await libraryMovies(env, ctx, only);
      return json(200, {
        hosted: true, dir: '', folders: [], recent: [], ...found,
        ...(room ? { roomLibraries: only, canManage: Boolean(user && (user.id === room.owner_id || user.role === 'admin')) } : { canManage: Boolean(user) }),
      });
    }
    if (p.startsWith('/api/libraries')) {
      const [, , , id, action, extra] = p.split('/');
      if (extra !== undefined) return json(404, { error: 'Not found' });
      return librariesApi(env, req, user, id, action);
    }
    if (p.startsWith('/api/')) return json(404, { error: 'Not on the hosted Sang' });

    if (p === '/ws') {
      const id = url.searchParams.get('room') || '';
      if (!ROOM_ID.test(id) || req.headers.get('Upgrade') !== 'websocket') return new Response('Not found', { status: 404 });
      const room = await env.DB.prepare('SELECT id, name FROM rooms WHERE id = ?').bind(id).first();
      if (!room) {
        // Close with Sang's "no such room" code, so the page says so instead of retrying.
        const { 0: client, 1: ws } = new WebSocketPair();
        ws.accept();
        ws.close(4404, 'There’s no room by that name any more');
        return new Response(null, { status: 101, webSocket: client });
      }
      await env.DB.prepare('UPDATE rooms SET last_used_at = ? WHERE id = ?').bind(Date.now(), id).run();
      return roomStub(env, room.id, room.name)('/ws', { headers: req.headers });
    }

    if (p === '/share') {
      const q = new URLSearchParams();
      for (const k of ['title', 'text', 'url']) if (url.searchParams.get(k)) q.set(k, url.searchParams.get(k));
      return Response.redirect(new URL('/?' + new URLSearchParams({ share: q.toString() }), url), 303);
    }
    if (p === '/' || p === '/login') {
      if (!user) {
        const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
        return new Response(LOGIN_PAGE({ first: n === 0, signups: env.SANG_SIGNUPS === 'open' }), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      if (p === '/login') return Response.redirect(new URL('/', url), 303);
      return page(env, req, '/home.html');
    }
    if (/^\/r\/[a-z0-9-]+\/?$/.test(p)) return page(env, req, '/index.html');
    return env.ASSETS.fetch(req);
  },
};

