// Tests for hosted Sang Phase 1: account-only enforcement, 1-time invite links,
// live D1 site settings, and admin-only management API.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sqlite = await import('node:sqlite').catch(() => null);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const worker = (await import('../worker/src/index.js')).default;

function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

let env, adminCookie = '', userCookie = '';
const roomCalls = [];
const switchPushes = [];

before(async () => {
  if (!sqlite) return;
  const db = new sqlite.DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(root, 'worker', 'migrations')).sort()) {
    db.exec(fs.readFileSync(path.join(root, 'worker', 'migrations', f), 'utf8'));
  }
  env = {
    DB: d1(db),
    ROOMS: {
      idFromName: (n) => n,
      get: () => ({
        fetch: async (r) => {
          const p = new URL(r.url).pathname;
          roomCalls.push(p);
          if (p === '/switches') switchPushes.push({ room: r.headers.get('X-Sang-Room'), switches: JSON.parse(r.headers.get('X-Sang-Switches')) });
          if (p === '/info') return Response.json({ people: 1, names: ['ravi'], members: [{ id: 1, name: 'ravi' }] });
          if (p === '/kick') return Response.json({ ok: true });
          return new Response('ok');
        },
      }),
    },
    ASSETS: { fetch: async (r) => new Response(`asset:${new URL(r.url).pathname}`, { status: 200 }) },
    SANG_SETUP_CODE: 'first-secret',
    SANG_SIGNUPS: 'closed',
    SANG_PUBLIC_URL: 'https://sang.example',
  };
  const res = await call('/api/auth/signup', { username: 'owner', password: 'owner-password', code: 'first-secret' }, '');
  assert.equal(res.status, 201);
  adminCookie = res.headers.get('set-cookie').split(';')[0];
});

function call(p, body, as = adminCookie) {
  const init = body === undefined
    ? { headers: as ? { cookie: as } : {} }
    : { method: 'POST', headers: { ...(as ? { cookie: as } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  return worker.fetch(new Request(`https://sang.example${p}`, init), env, { waitUntil: () => {} });
}

test('account-only enforcement: signed-out requests cannot open rooms, ws, or APIs', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  const rPage = await call('/r/movie-night-1234', undefined, '');
  assert.equal(rPage.status, 303);
  assert.equal(rPage.headers.get('location'), 'https://sang.example/login?next=%2Fr%2Fmovie-night-1234');

  assert.equal((await call('/ws?room=movie-night-1234', undefined, '')).status, 401);
  assert.equal((await call('/api/rooms', undefined, '')).status, 401);
  assert.equal((await call('/api/movies', undefined, '')).status, 401);
  assert.equal((await call('/api/admin/overview', undefined, '')).status, 401);

  const me = await (await call('/api/me', undefined, '')).json();
  assert.equal(me.accountOnly, true);
  assert.equal(me.signups, false);
});

test('1-time invite links: works with signups closed, fails on reuse', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  // Public signup blocked when closed.
  const blocked = await call('/api/auth/signup', { username: 'stranger', password: 'long-password' }, '');
  assert.equal(blocked.status, 403);

  // Admin creates 1-time invite.
  const invRes = await call('/api/admin/invites', {});
  assert.equal(invRes.status, 201);
  const inv = await invRes.json();
  assert.ok(inv.url.startsWith('https://sang.example/invite/'));

  // Invite check endpoint reports valid before redemption.
  const chkValid = await (await call(`/api/auth/invite/${inv.code}`, undefined, '')).json();
  assert.equal(chkValid.valid, true);

  // Unknown invite code reports invalid.
  const chkBad = await (await call('/api/auth/invite/does-not-exist-9999', undefined, '')).json();
  assert.equal(chkBad.valid, false);
  assert.equal(chkBad.reason, 'invalid');

  // Invite route serves the SPA shell for signed-out visitor.
  const pageRes = await call(`/invite/${inv.code}`, undefined, '');
  assert.equal(pageRes.status, 200);
  const html = await pageRes.text();
  assert.ok(html.includes('index.html'));

  // Redeem invite -> creates user account.
  const joinRes = await call('/api/auth/signup', { username: 'friend1', password: 'friend-password', invite: inv.code }, '');
  assert.equal(joinRes.status, 201);
  userCookie = joinRes.headers.get('set-cookie').split(';')[0];

  // Invite check immediately reports used after redemption.
  const chkUsed = await (await call(`/api/auth/invite/${inv.code}`, undefined, '')).json();
  assert.equal(chkUsed.valid, false);
  assert.equal(chkUsed.reason, 'used');

  // Reusing same invite fails.
  const reuse = await call('/api/auth/signup', { username: 'friend2', password: 'friend-password', invite: inv.code }, '');
  assert.equal(reuse.status, 403);
});

test('admin API: non-admin forbidden, admin manages users, switches & live rooms', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  // Non-admin rejected everywhere in /api/admin/*.
  assert.equal((await call('/api/admin/overview', undefined, userCookie)).status, 403);
  assert.equal((await call('/api/admin/invites', {}, userCookie)).status, 403);
  assert.equal((await call('/api/admin/settings', { signups: 'open' }, userCookie)).status, 403);

  // Admin creates user directly.
  const add = await call('/api/admin/users', { username: 'friend2', password: 'another-password' });
  assert.equal(add.status, 201);
  const created = await add.json();

  // Admin updates live site switches & signups in D1.
  const setRes = await call('/api/admin/settings', { signups: 'open', switches: { videoCalls: false, maxPeople: 6 } });
  assert.equal(setRes.status, 200);
  const setBody = await setRes.json();
  assert.equal(setBody.signups, 'open');
  assert.equal(setBody.switches.videoCalls, false);
  assert.equal(setBody.switches.maxPeople, 6);
  assert.equal(setBody.switches.uploads, false);

  // Admin overview includes users, rooms, switches.
  const ov = await (await call('/api/admin/overview', undefined)).json();
  assert.equal(ov.users.length, 3);
  assert.equal(ov.signups, 'open');

  // Admin cannot delete self, can revoke & delete other user.
  const selfId = ov.users.find((u) => u.username === 'owner').id;
  assert.equal((await call(`/api/admin/users/${selfId}/delete`, {})).status, 400);
  assert.equal((await call(`/api/admin/users/${created.id}/revoke`, {})).status, 200);
  assert.equal((await call(`/api/admin/users/${created.id}/delete`, {})).status, 200);

  // Admin can kick from a live room.
  const r = await (await call('/api/rooms', { name: 'Watch' })).json();
  const kick = await call(`/api/admin/rooms/${r.id}/kick`, { id: 1, minutes: 10 });
  assert.equal(kick.status, 200);
  assert.ok(roomCalls.includes('/kick'));
});

test('ephemeral watches, pin toggle, zero-DO home rooms & cross-device watch_progress', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  // Ephemeral watch starts unpinned; hidden when active_people = 0, visible once pinned.
  const wRes = await call('/api/rooms', { name: 'Quick Watch', ephemeral: true });
  assert.equal(wRes.status, 201);
  const w = await wRes.json();
  assert.equal(w.pinned, false);

  const before = await (await call('/api/rooms', undefined)).json();
  assert.equal(before.rooms.some((x) => x.id === w.id), false);

  const pinRes = await call(`/api/rooms/${w.id}/pin`, { pinned: true });
  assert.equal(pinRes.status, 200);
  const after = await (await call('/api/rooms', undefined)).json();
  assert.equal(after.rooms.some((x) => x.id === w.id && x.pinned === true), true);

  // Per-user watch_progress persists and is returned in /api/movies recent.
  const progRes = await call('/api/progress', { movie: 'drive:abc123456789012345678', title: 'Sintel', pos: 420, duration: 900 });
  assert.equal(progRes.status, 200);
  const mov = await (await call('/api/movies', undefined)).json();
  assert.equal(mov.recent.length, 1);
  assert.equal(mov.recent[0].movie, 'drive:abc123456789012345678');
  assert.equal(mov.recent[0].pos, 420);
  // Every video's place comes with it, so covers can show what was watched.
  assert.deepEqual(mov.progress['drive:abc123456789012345678'], [420, 900]);
});

test('admin number switches: limits in overview, checked on the server, pushed to rooms people are in', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  const ov = await (await call('/api/admin/overview', undefined)).json();
  assert.deepEqual(ov.limits.maxPeople, { min: 2, max: 50 });
  assert.deepEqual(ov.limits.callMax, { min: 2, max: 8 });

  assert.equal((await call('/api/admin/settings', { switches: { maxPeople: 51 } })).status, 400);
  assert.equal((await call('/api/admin/settings', { switches: { callMax: 1 } })).status, 400);
  assert.equal((await call('/api/admin/settings', { switches: { chat: 'yes' } })).status, 400);

  const busy = await (await call('/api/rooms', { name: 'Busy' })).json();
  const quiet = await (await call('/api/rooms', { name: 'Quiet' })).json();
  await env.DB.prepare('UPDATE rooms SET active_people = 2 WHERE id = ?').bind(busy.id).run();
  switchPushes.length = 0;
  const res = await call('/api/admin/settings', { switches: { callMax: 3, chat: false } });
  assert.equal(res.status, 200);
  assert.equal(switchPushes.length, 1);
  assert.equal(switchPushes[0].room, busy.id);
  assert.equal(switchPushes[0].switches.callMax, 3);
  assert.equal(switchPushes[0].switches.chat, false);
  assert.ok(!switchPushes.some((x) => x.room === quiet.id));

  // The same values again change nothing, so no room is woken.
  switchPushes.length = 0;
  await call('/api/admin/settings', { switches: { callMax: 3 } });
  assert.equal(switchPushes.length, 0);
});

test('call relay: only signed-in people get servers, with the relay when it is set up', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  assert.equal((await call('/api/ice', undefined, '')).status, 401);
  const plain = await (await call('/api/ice')).json();
  assert.equal(plain.relay, false);
  assert.ok(plain.iceServers.every((s) => !String(s.urls).includes('turn')));

  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), auth: init?.headers?.Authorization });
    return Response.json({ iceServers: [{ urls: ['stun:x'] }, { urls: ['turn:t'], username: 'u', credential: 'c' }] }, { status: 201 });
  };
  env.TURN_KEY_ID = 'key1';
  env.TURN_KEY_API_TOKEN = 'tok';
  try {
    const on = await (await call('/api/ice')).json();
    assert.equal(on.relay, true);
    assert.equal(on.iceServers[1].username, 'u');
    assert.ok(asked[0].url.includes('/turn/keys/key1/credentials/generate-ice-servers'));
    assert.equal(asked[0].auth, 'Bearer tok');
    globalThis.fetch = async () => new Response('no', { status: 500 });
    assert.equal((await (await call('/api/ice')).json()).relay, false, 'a failing relay service leaves STUN');
  } finally {
    globalThis.fetch = realFetch;
    delete env.TURN_KEY_ID;
    delete env.TURN_KEY_API_TOKEN;
  }
});

test('sign-in links: the admin makes one, it signs that account in once, and never an admin', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  const { id } = await (await call('/api/admin/users', { username: 'linked', password: 'linked-password' })).json();
  const make = async () => {
    const res = await call(`/api/admin/users/${id}/login-link`, {});
    assert.equal(res.status, 201);
    const { url } = await res.json();
    assert.match(url, /^https:\/\/sang\.example\/signin#[0-9a-f]{64}$/);
    return url.split('#')[1];
  };
  const use = (token, as = '') => call('/api/auth/link', { token }, as);
  const nameOf = async (res) => (await (await call('/api/me', undefined, res.headers.get('set-cookie').split(';')[0])).json()).user;

  // Only the admin makes them, and not for an admin's account or one that isn't there.
  assert.equal((await call(`/api/admin/users/${id}/login-link`, {}, userCookie)).status, 403);
  assert.equal((await call(`/api/admin/users/${id}/login-link`, {}, '')).status, 401);
  assert.equal((await call('/api/admin/users/1/login-link', {})).status, 400);
  assert.equal((await call('/api/admin/users/9999/login-link', {})).status, 404);

  // Opening the page (a chat app's preview does) doesn't use it up; signing in does, and only once.
  const token = await make();
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM login_links WHERE token_hash = ?').bind(token).first()).n, 0, 'only its hash is stored');
  assert.equal((await call('/signin', undefined, '')).status, 200);
  const both = await Promise.all([use(token), use(token)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 403]);
  assert.deepEqual(await nameOf(both.find((r) => r.status === 200)), { name: 'linked', admin: false });
  assert.equal((await use(token)).status, 403);
  for (const bad of ['', 'x', 'f'.repeat(64), null]) assert.equal((await use(bad)).status, 403);

  // Used by someone signed in as another account: that session ends here.
  const old = (await call('/api/auth/login', { username: 'friend1', password: 'friend-password' }, '')).headers.get('set-cookie').split(';')[0];
  assert.equal((await use(await make(), old)).status, 200);
  assert.equal((await (await call('/api/me', undefined, old)).json()).user, null);

  // Run out, stopped by Sign out everywhere, or its account deleted.
  const late = await make();
  await env.DB.prepare('UPDATE login_links SET expires_at = ?').bind(Date.now() - 1).run();
  assert.equal((await use(late)).status, 403);
  const stopped = await make();
  await call(`/api/admin/users/${id}/revoke`, {});
  assert.equal((await use(stopped)).status, 403);
  const gone = await make();
  await call(`/api/admin/users/${id}/delete`, {});
  assert.equal((await use(gone)).status, 403);
});

// Wrong passwords, each from an address of its own choosing.
const signIn = (username, password, ip) => worker.fetch(new Request('https://sang.example/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ username, password }),
}), env, { waitUntil: () => {} });

test('wrong passwords: one home’s addresses count as one, and a name has a limit of its own', { skip: !sqlite && 'needs node:sqlite' }, async () => {
  for (const username of ['meera', 'kabir']) assert.equal((await call('/api/admin/users', { username, password: 'right-password' })).status, 201);
  // One home has as many IPv6 addresses as it likes: five tries, not five for each.
  const home = (n) => `2001:db8:0:7::${n.toString(16)}`;
  for (let n = 1; n <= 5; n++) assert.equal((await signIn('meera', 'wrong-password', home(n))).status, 403);
  const held = await signIn('meera', 'right-password', home(6));
  assert.equal(held.status, 429);
  assert.ok(Number(held.headers.get('Retry-After')) > 0);
  for (let n = 7; n <= 40; n++) assert.equal((await signIn('meera', 'wrong-password', home(n))).status, 429);
  assert.equal((await signIn('kabir', 'right-password', '192.0.2.9')).status, 200);
  assert.equal((await signIn('meera', 'right-password', '2001:db8:0:8::1')).status, 200, 'one home can’t keep meera out everywhere');

  // From many places at once: a name’s own limit holds them all, and only for that name.
  await env.DB.prepare('DELETE FROM login_fails').run();
  for (let n = 1; n <= 10; n++) assert.equal((await signIn('meera', 'right-password', `198.51.100.${n}`)).status, 200);
  for (let n = 1; n <= 30; n++) assert.equal((await signIn('meera', 'wrong-password', `203.0.113.${n}`)).status, 403, 'signing in used none of them up');
  assert.equal((await signIn('meera', 'right-password', '192.0.2.1')).status, 429);
  assert.equal((await signIn('kabir', 'right-password', '192.0.2.1')).status, 200);
  // The wait ends by itself.
  await env.DB.prepare('UPDATE login_fails SET until = ?').bind(Date.now() - 1).run();
  assert.equal((await signIn('meera', 'right-password', '192.0.2.1')).status, 200);
});
