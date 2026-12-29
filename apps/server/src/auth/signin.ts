import { eq } from 'drizzle-orm';
import type { LiveSang, LiveSession, NotLet } from '../bring/live.ts';
import type { Db } from '../core/db.ts';
import { sessions, users } from '../db/schema/index.ts';
import { giveBackTry, takeTry } from '../limits/attempts.ts';
import { takeSigninLink } from './links.ts';
import { checkPassword, hashPassword, isOldHash } from './password.ts';
import { newSession } from './sessions.ts';
import { hashWord } from './words.ts';

export interface From {
  address: string;
  device: string;
  /** The cookie this browser already had: signing in ends that session. */
  before: string | null;
}
export interface SignedIn {
  /** For the cookie. */
  word: string;
  /** The session's public id. */
  session: string;
  /** Their first time here: what they have on the Sang before is still to come. bring/bring.ts ends that session. */
  bring?: { userId: number; there: LiveSession };
}
interface Typed {
  username: string;
  password: string;
}

/**
 * Signs in by name and password. `live`: a name nobody has here yet may still be someone's on the
 * Sang before this one. If it is, and the password is right there, they get an account here with
 * the same ones.
 */
export async function signIn(
  db: Db,
  { username, password }: Typed,
  from: From,
  now: number,
  live: LiveSang | null = null,
): Promise<SignedIn | NotLet> {
  const wait = await takeTry(db, username, from.address, now);
  if (wait > 0) return { why: 'wait', ms: wait };
  const [user] = await db
    .select({ id: users.id, passHash: users.passHash })
    .from(users)
    .where(eq(users.username, username));
  if (!user && live) return comeOver(db, { username, password }, from, now, live);
  if (!(await checkPassword(password, user?.passHash ?? null)) || !user) return { why: 'wrong' };
  await giveBackTry(db, username, from.address, now);
  if (isOldHash(user.passHash)) {
    await db
      .update(users)
      .set({ passHash: await hashPassword(password) })
      .where(eq(users.id, user.id));
  }
  return enter(db, user.id, from, now, 'password');
}

async function comeOver(db: Db, typed: Typed, from: From, now: number, live: LiveSang): Promise<SignedIn | NotLet> {
  const there = await live.signIn(typed.username, typed.password, from.address);
  if ('why' in there) return there;
  let first = false;
  try {
    const [made] = await db
      .insert(users)
      .values({
        username: typed.username,
        passHash: await hashPassword(typed.password),
        role: there.admin ? 'admin' : 'user',
        createdAt: now,
        bringing: 'waiting',
      })
      .onConflictDoNothing({ target: users.username })
      .returning({ id: users.id });
    await giveBackTry(db, typed.username, from.address, now);
    // Two first sign-ins at once: the other one made the account.
    if (!made) return await signIn(db, typed, from, now);
    const entered = await enter(db, made.id, from, now, 'password');
    first = true;
    return { ...entered, bring: { userId: made.id, there } };
  } finally {
    if (!first) await there.end();
  }
}

/** Signs in by the admin's one-use link. Null: it was used already, or has run out. */
export async function signInByLink(db: Db, word: string, from: From, now: number): Promise<SignedIn | null> {
  const userId = await takeSigninLink(db, word, now);
  return userId === null ? null : enter(db, userId, from, now, 'link');
}

async function enter(db: Db, userId: number, from: From, now: number, how: 'password' | 'link'): Promise<SignedIn> {
  const { word, row } = await newSession(userId, from.device, now, how);
  await db.batch([
    db.delete(sessions).where(eq(sessions.tokenHash, from.before ? await hashWord(from.before) : '')),
    db.insert(sessions).values(row),
  ]);
  return { word, session: row.id };
}
