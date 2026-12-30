import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readOwn } from '../../src/auth/sessions.ts';
import { signIn } from '../../src/auth/signin.ts';
import { toText } from '../../src/core/bytes.ts';
import { database } from '../../src/core/db.ts';
import { users } from '../../src/db/schema/index.ts';
import { PASSWORD, SITE, theSiteBefore } from '../before.ts';
import { reset } from '../helpers.ts';

afterEach(() => reset());

const db = database(env);
const T = 1_800_000_000_000;
const from = { address: '203.0.113.7', device: 'Chrome on Windows', before: null };
const password = PASSWORD;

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
    // Their own address was counted there. The session stays open to read what is theirs, and no longer.
    expect(asked[0]?.headers.get('cf-connecting-ip')).toBe('203.0.113.7');
    expect(asked[0]?.headers.get('origin')).toBe(SITE);
    expect(open()).toBe(1);
    await got.bring?.there.end();
    expect(asked.map((one) => one.path)).toEqual(['/api/auth/login', '/api/me', '/api/auth/logout']);
    expect(open()).toBe(0);
    // From now on it isn't asked any more, also not about a wrong password.
    expect(await signIn(db, { username: 'ana', password }, from, T, live)).toHaveProperty('word');
    expect(await signIn(db, { username: 'ana', password: 'wrong horse' }, from, T, live)).toEqual({ why: 'wrong' });
    expect(asked).toHaveLength(3);
  });

  it('isn’t asked about someone who is here already with the password they had there', async () => {
    const { live, asked } = theSiteBefore();
    const salt = new Uint8Array(16);
    const typed = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
      'deriveBits',
    ]);
    const how = { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 };
    const hash = new Uint8Array(await crypto.subtle.deriveBits(how, typed, 256));
    await db.insert(users).values({
      username: 'ana',
      passHash: `pbkdf2$100000$${toText(salt)}$${toText(hash)}`,
      role: 'user',
      createdAt: T,
      bringing: 'none',
    });
    expect(await signIn(db, { username: 'ana', password: 'wrong horse' }, from, T, live)).toEqual({ why: 'wrong' });
    expect(await signIn(db, { username: 'ana', password }, from, T, live)).toHaveProperty('word');
    // It's kept the new way from then on, and still the same password.
    const [now] = await db.select({ passHash: users.passHash }).from(users);
    expect(now?.passHash).toMatch(/^scrypt\$/);
    expect(await signIn(db, { username: 'ana', password }, from, T, live)).toHaveProperty('word');
    expect(asked).toEqual([]);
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
    // One of them brings the things. The other's session is over.
    expect(both.filter((got) => 'bring' in got)).toHaveLength(1);
    expect(open()).toBe(1);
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
