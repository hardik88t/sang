import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readOwn } from '../../src/auth/sessions.ts';
import { signIn } from '../../src/auth/signin.ts';
import { liveSang } from '../../src/bring/live.ts';
import { database } from '../../src/core/db.ts';
import { users } from '../../src/db/schema/index.ts';
import { reset } from '../helpers.ts';

afterEach(() => reset());

const db = database(env);
const T = 1_800_000_000_000;
const from = { address: '203.0.113.7', device: 'Chrome on Windows', before: null };
const password = 'correct horse';
const SITE = 'https://before.test';

/** Answers as the Sang before this one does (checked against it running locally). It knows Ana. */
function theSiteBefore(more: { admin?: boolean; name?: string; login?: () => Response } = {}) {
  const asked: { path: string; headers: Headers }[] = [];
  let open = 0;
  const binding = {
    async fetch(link: string, init: RequestInit) {
      const { pathname: path } = new URL(link);
      const headers = new Headers(init.headers);
      asked.push({ path, headers });
      if (path === '/api/auth/login') {
        if (more.login) return more.login();
        const sent = JSON.parse(String(init.body)) as { username: string; password: string };
        if (sent.username !== 'ana' || sent.password !== password) return Response.json({}, { status: 403 });
        open++;
        return Response.json({ ok: true }, { headers: { 'set-cookie': 'sang_session=there; Path=/; HttpOnly' } });
      }
      if (headers.get('cookie') !== 'sang_session=there') return new Response('', { status: 401 });
      if (path === '/api/auth/logout') open--;
      return Response.json({ user: { name: more.name ?? 'ana', admin: more.admin ?? false } });
    },
  };
  return { asked, open: () => open, live: liveSang(SITE, binding as unknown as Fetcher) };
}
const people = () => db.select({ username: users.username, role: users.role, bringing: users.bringing }).from(users);

describe('the first sign-in of someone from the Sang before', () => {
  it('makes their account here, with the same name and password', async () => {
    const { live, asked, open } = theSiteBefore();
    const got = await signIn(db, { username: 'ana', password }, from, T, live);
    if ('why' in got) throw new Error(got.why);
    expect(await readOwn(db, got.session, T)).toMatchObject({
      viewer: { username: 'ana', role: 'user' },
      account: { bringing: 'waiting' },
    });
    // Their own address was counted there, and nothing stays open.
    expect(asked[0]?.headers.get('cf-connecting-ip')).toBe('203.0.113.7');
    expect(asked[0]?.headers.get('origin')).toBe(SITE);
    expect(asked.map((one) => one.path)).toEqual(['/api/auth/login', '/api/me', '/api/auth/logout']);
    expect(open()).toBe(0);
    // From now on it isn't asked any more, also not about a wrong password.
    expect(await signIn(db, { username: 'ana', password }, from, T, live)).toHaveProperty('word');
    expect(await signIn(db, { username: 'ana', password: 'wrong horse' }, from, T, live)).toEqual({ why: 'wrong' });
    expect(asked).toHaveLength(3);
  });

  it('keeps the admin the admin', async () => {
    await signIn(db, { username: 'ana', password }, from, T, theSiteBefore({ admin: true }).live);
    expect(await people()).toEqual([{ username: 'ana', role: 'admin', bringing: 'waiting' }]);
  });

  it('makes one account when they press twice', async () => {
    const { live, open } = theSiteBefore();
    const both = await Promise.all([1, 2].map(() => signIn(db, { username: 'ana', password }, from, T, live)));
    for (const got of both) expect(got).toHaveProperty('word');
    expect(await people()).toHaveLength(1);
    expect(open()).toBe(0);
  });

  it.each([
    ['a wrong password', { login: undefined }, 'wrong horse', { why: 'wrong' }],
    ['too many tries there', { login: () => slow('45') }, password, { why: 'wait', ms: 45_000 }],
    ['a site that is down', { login: () => new Response('', { status: 503 }) }, password, { why: 'away' }],
    ['someone else’s session', { name: 'ben', admin: true }, password, { why: 'away' }],
    ['no answer', { login: fails }, password, { why: 'away' }],
  ])('makes nothing after %s', async (_what, more, typed, why) => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { login, ...rest } = more as { login?: () => Response };
    const { live, open } = theSiteBefore({ ...rest, ...(login ? { login } : {}) });
    expect(await signIn(db, { username: 'ana', password: typed }, from, T, live)).toEqual(why);
    expect(await people()).toEqual([]);
    expect(open()).toBe(0);
    expect(JSON.stringify(warned.mock.calls)).not.toContain(password);
  });
});

const slow = (seconds: string) => Response.json({}, { status: 429, headers: { 'retry-after': seconds } });
const fails = (): Response => {
  throw new Error(`could not send ${password}`);
};
