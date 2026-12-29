import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nobodyYet, signUp } from '../../src/auth/accounts.ts';
import { LINK_LASTS, lookAtLink, makeInvite, makeSigninLink, sweepLinks } from '../../src/auth/links.ts';
import { COST } from '../../src/auth/password.ts';
import {
  endOtherSessions,
  endSession,
  IDLE,
  LONGEST,
  listSessions,
  readOwn,
  readSession,
  sweepSessions,
} from '../../src/auth/sessions.ts';
import { signIn, signInByLink } from '../../src/auth/signin.ts';
import { database } from '../../src/core/db.ts';
import { links, sessions, users } from '../../src/db/schema/index.ts';
import { reset } from '../helpers.ts';

// The rules of accounts, links and sessions, on a clock the test sets.
const db = database(env);
const T = 1_800_000_000_000;
const HOUR = 3_600_000;
const password = 'correct horse';
const device = 'Chrome on Windows';
const from = (before: string | null = null) => ({ address: '203.0.113.7', device, before });
const rows = async (table: string) => (await env.DB.prepare(`SELECT count(*) n FROM ${table}`).first<number>('n')) ?? 0;
const wordOf = (link: { path: string } | null) => link?.path.split('#')[1] ?? '';

const join = async (username: string, word: string, now = T) =>
  signUp(db, { username, password, device }, { by: 'invite', word }, now);
/** An account and its cookie. */
async function person(username: string) {
  const made = await join(username, wordOf(await makeInvite(db, olga.id, T)));
  if (typeof made === 'string') throw new Error(made);
  return { ...made, id: (await readSession(db, made.word, T))?.viewer.id ?? 0 };
}

let olga: { word: string; session: string; id: number };
beforeEach(async () => {
  const made = await signUp(db, { username: 'olga', password, device }, { by: 'first' }, T);
  if (typeof made === 'string') throw new Error(made);
  olga = { ...made, id: (await readSession(db, made.word, T))?.viewer.id ?? 0 };
});
afterEach(() => reset());

describe('the first account', () => {
  it('runs Sang, and is signed in', async () => {
    expect(await nobodyYet(db)).toBe(false);
    const viewer = (await readSession(db, olga.word, T))?.viewer;
    expect(viewer).toEqual({ id: olga.id, username: 'olga', role: 'admin', trusted: false });
  });
  it('is only ever one, also when two come at once', async () => {
    await db.delete(users);
    const both = await Promise.all(
      ['ana', 'ben'].map((username) => signUp(db, { username, password, device }, { by: 'first' }, T)),
    );
    expect(both.filter((made) => made === 'not_first')).toHaveLength(1);
    expect([await rows('users'), await rows('sessions')]).toEqual([1, 1]);
  });
  it('never gets a number someone had before', async () => {
    const { id } = await person('ana');
    await db.delete(users).where(eq(users.id, id));
    expect((await person('ben')).id).toBeGreaterThan(id);
  });
});

describe('an invite', () => {
  it('lets one person in, as an ordinary account', async () => {
    const word = wordOf(await makeInvite(db, olga.id, T));
    expect(await lookAtLink(db, word, T)).toEqual({ is: 'invite', from: 'olga' });
    const ana = await join('ana', word);
    if (typeof ana === 'string') throw new Error(ana);
    expect((await readSession(db, ana.word, T))?.viewer).toMatchObject({
      username: 'ana',
      role: 'user',
      trusted: false,
    });
    expect(await lookAtLink(db, word, T)).toEqual({ is: 'used' });
    expect(await join('ben', word)).toBe('invite_gone');
    expect(await rows('users')).toBe(2);
  });
  it('cannot be shared by two who press at once', async () => {
    const word = wordOf(await makeInvite(db, olga.id, T));
    const both = await Promise.all([join('ana', word), join('ben', word)]);
    expect(both.filter((made) => made === 'invite_gone')).toHaveLength(1);
    expect([await rows('users'), await rows('sessions')]).toEqual([2, 2]);
  });
  it('is not lost to a name that is taken', async () => {
    const word = wordOf(await makeInvite(db, olga.id, T));
    expect(await join('olga', word)).toBe('name_taken');
    expect(await rows('sessions')).toBe(1);
    expect(await join('ana', word)).toHaveProperty('word');
  });
  it('runs out after a day, and is swept', async () => {
    const word = wordOf(await makeInvite(db, olga.id, T));
    expect(await lookAtLink(db, word, T + LINK_LASTS)).toEqual({ is: 'expired' });
    expect(await join('ana', word, T + LINK_LASTS)).toBe('invite_gone');
    await sweepLinks(db, T + LINK_LASTS);
    expect(await lookAtLink(db, word, T)).toEqual({ is: 'unknown' });
  });
  it('is stored as something that opens nothing', async () => {
    const word = wordOf(await makeInvite(db, olga.id, T));
    const [row] = await db.select().from(links);
    expect(JSON.stringify(row)).not.toContain(word);
    for (const other of [row?.tokenHash, row?.id]) {
      expect(await lookAtLink(db, other ?? '', T)).toEqual({ is: 'unknown' });
    }
  });
  it('signs nobody in, and a sign-in link invites nobody', async () => {
    const ana = await person('ana');
    expect(await signInByLink(db, wordOf(await makeInvite(db, olga.id, T)), from(), T)).toBeNull();
    expect(await join('ben', wordOf(await makeSigninLink(db, ana.id, olga.id, T)))).toBe('invite_gone');
  });
});

describe('a sign-in link', () => {
  it('signs one account in, once, and lets it choose a password for a while', async () => {
    const ana = await person('ana');
    const word = wordOf(await makeSigninLink(db, ana.id, olga.id, T));
    expect(await lookAtLink(db, word, T)).toEqual({ is: 'signin', username: 'ana' });
    const both = await Promise.all([signInByLink(db, word, from(), T), signInByLink(db, word, from(), T)]);
    const [got, ...more] = both.filter((one) => one !== null);
    expect(more).toEqual([]);
    expect((await readOwn(db, got?.session ?? '', T))?.account.mayReset).toBe(true);
    expect((await readOwn(db, got?.session ?? '', T + HOUR))?.account.mayReset).toBe(false);
    expect((await readOwn(db, ana.session, T))?.account.mayReset).toBe(false);
    expect(await lookAtLink(db, word, T)).toEqual({ is: 'used' });
  });
  it('is never made for an admin, and dies when its person becomes one', async () => {
    const ana = await person('ana');
    expect(await makeSigninLink(db, olga.id, olga.id, T)).toBeNull();
    expect(await makeSigninLink(db, 9999, olga.id, T)).toBeNull();
    const word = wordOf(await makeSigninLink(db, ana.id, olga.id, T));
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, ana.id));
    expect(await lookAtLink(db, word, T)).toEqual({ is: 'unknown' });
    expect(await signInByLink(db, word, from(), T)).toBeNull();
  });
  it('ends the session this browser had', async () => {
    const ana = await person('ana');
    await signInByLink(db, wordOf(await makeSigninLink(db, ana.id, olga.id, T)), from(olga.word), T);
    expect(await readSession(db, olga.word, T)).toBeNull();
  });
});

describe('signing in', () => {
  it('takes the right password only, and does not say what was wrong', async () => {
    expect(await signIn(db, { username: 'olga', password }, from(), T)).toHaveProperty('word');
    expect(await signIn(db, { username: 'olga', password: 'wrong horse' }, from(), T)).toEqual({ why: 'wrong' });
    expect(await signIn(db, { username: 'nobody', password }, from(), T)).toEqual({ why: 'wrong' });
  });
  it('is asked to wait after five wrong ones, also with the right password', async () => {
    for (let i = 0; i < 5; i++)
      expect(await signIn(db, { username: 'olga', password: `wrong ${i}` }, from(), T)).toEqual({ why: 'wrong' });
    expect(await signIn(db, { username: 'olga', password }, from(), T)).toEqual({ why: 'wait', ms: 30_000 });
    expect(await signIn(db, { username: 'olga', password }, from(), T + 30_000)).toHaveProperty('word');
  });
  it('makes a cheap hash again', async () => {
    COST.log2N += 1;
    try {
      expect(await signIn(db, { username: 'olga', password }, from(), T)).toHaveProperty('word');
      const [after] = await db.select().from(users);
      expect(after?.passHash.split('$')[1]).toBe(String(COST.log2N));
    } finally {
      COST.log2N -= 1;
    }
    expect(await signIn(db, { username: 'olga', password }, from(), T)).toHaveProperty('word');
  });
});

describe('a session', () => {
  it('is nobody’s when the cookie is not one of ours', async () => {
    const [row] = await db.select().from(sessions);
    for (const word of [null, '', 'x', 'f'.repeat(32), row?.tokenHash ?? '', row?.id ?? ''])
      expect(await readSession(db, word, T)).toBeNull();
  });
  it('lasts while it is used, and a year at most', async () => {
    const use = async (now: number) => {
      const found = await readSession(db, olga.word, now);
      await found?.note?.();
      return found !== null;
    };
    for (let now = T; now < T + LONGEST; now += IDLE - HOUR) expect(await use(now)).toBe(true);
    expect(await use(T + LONGEST)).toBe(false);
  });
  it('ends when it has not been used for 60 days, and is swept', async () => {
    expect(await readSession(db, olga.word, T + IDLE - 1)).not.toBeNull();
    expect(await readSession(db, olga.word, T + IDLE)).toBeNull();
    expect(await listSessions(db, olga.id, T + IDLE)).toEqual([]);
    await sweepSessions(db, T + IDLE);
    expect(await rows('sessions')).toBe(0);
  });
  it('is written down as used once an hour, not each time', async () => {
    expect((await readSession(db, olga.word, T + HOUR - 1))?.note).toBeNull();
    expect((await readSession(db, olga.word, T + HOUR))?.note).not.toBeNull();
  });
  it('can be ended by its owner only', async () => {
    const ana = await person('ana');
    expect(await endSession(db, ana.id, olga.session)).toBeNull();
    expect(await readSession(db, olga.word, T)).not.toBeNull();
    expect(await endSession(db, olga.id, olga.session)).toEqual({ id: olga.session });
    expect(await readSession(db, olga.word, T)).toBeNull();
    expect(await readSession(db, ana.word, T)).not.toBeNull();
  });
  it('can end all the others, and nobody else’s', async () => {
    const ana = await person('ana');
    const again = await signIn(db, { username: 'olga', password }, from(), T + 1);
    if ('why' in again) throw new Error(again.why);
    expect(await endOtherSessions(db, olga.id, again.session)).toEqual([{ id: olga.session }]);
    expect(await readSession(db, olga.word, T + 1)).toBeNull();
    for (const { word } of [again, ana]) expect(await readSession(db, word, T + 1)).not.toBeNull();
  });
  it('goes with the account', async () => {
    await db.delete(users).where(eq(users.id, olga.id));
    expect(await readSession(db, olga.word, T)).toBeNull();
    expect(await rows('sessions')).toBe(0);
  });
});
