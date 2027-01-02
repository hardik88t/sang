import { randomId } from '@sang/kit';
import type { Viewer } from '@sang/protocol';
import { and, desc, eq, gt, lte, ne } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import { sessions, users } from '../db/schema/index.ts';
import { hashWord, isWord, newWord } from './words.ts';

const DAY = 24 * 60 * 60_000;
/** A session ends this long after it was last used, */
export const IDLE = 60 * DAY;
/** and this long after it began, however much it's used. */
export const LONGEST = 365 * DAY;
/** "Last used" is written at most this often, so reading a page isn't a write each time. */
const NOTE_EVERY = 60 * 60_000;
/** After a sign-in link: how long a new password may be set without the old one. */
const RESET = 15 * 60_000;
/** Bringing someone's things over is over by then, one way or the other. */
const BRINGING_MS = 2 * 60_000;

/** A session to insert, and the word that goes in its cookie. */
export async function newSession(userId: number, device: string, now: number, how: 'password' | 'link' = 'password') {
  const word = newWord();
  const row = {
    tokenHash: await hashWord(word),
    id: randomId(12),
    userId,
    device,
    createdAt: now,
    seenAt: now,
    expiresAt: now + IDLE,
    resetUntil: how === 'link' ? now + RESET : 0,
  };
  return { word, row };
}

/** Who a cookie belongs to. `note` is left to do after the answer has gone out. */
export async function readSession(
  db: Db,
  word: string | null,
  now: number,
): Promise<{ viewer: Viewer; session: string; note: (() => Promise<unknown>) | null } | null> {
  if (!word || !isWord(word)) return null;
  const tokenHash = await hashWord(word);
  const [row] = await db
    .select({
      viewer: { id: users.id, username: users.username, role: users.role, trusted: users.trusted },
      id: sessions.id,
      createdAt: sessions.createdAt,
      seenAt: sessions.seenAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);
  if (!row) return null;
  const note =
    now - row.seenAt < NOTE_EVERY
      ? null
      : () =>
          db
            .update(sessions)
            .set({ seenAt: now, expiresAt: Math.min(now + IDLE, row.createdAt + LONGEST) })
            .where(eq(sessions.tokenHash, tokenHash));
  return { viewer: row.viewer, session: row.id, note };
}

export const listSessions = (db: Db, userId: number, now: number) =>
  db
    .select({ id: sessions.id, device: sessions.device, createdAt: sessions.createdAt, seenAt: sessions.seenAt })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
    .orderBy(desc(sessions.seenAt));

/** Ends one of this account's sessions. Null when it isn't theirs. */
export async function endSession(db: Db, userId: number, id: string): Promise<{ id: string } | null> {
  const [gone] = await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), eq(sessions.id, id)))
    .returning({ id: sessions.id });
  return gone ?? null;
}

/** Ends all of this account's sessions but one, and says which. */
export const endOtherSessions = (db: Db, userId: number, but: string) =>
  db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), ne(sessions.id, but)))
    .returning({ id: sessions.id });

export const sweepSessions = (db: Db, now: number) => db.delete(sessions).where(lte(sessions.expiresAt, now));

/** What only its owner sees of an account, and of the session asking. */
export async function readOwn(db: Db, session: string, now: number) {
  const [row] = await db
    .select({
      viewer: { id: users.id, username: users.username, role: users.role, trusted: users.trusted },
      bringing: users.bringing,
      stayed: users.stayed,
      emojis: users.emojis,
      since: users.createdAt,
      resetUntil: sessions.resetUntil,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, session));
  if (!row) return null;
  // The work after an answer is stopped when it takes too long, and then nobody is left to say so.
  const stopped = row.bringing === 'waiting' && now - row.since > BRINGING_MS;
  const bringing = stopped ? ('failed' as const) : row.bringing;
  const { viewer, stayed, emojis, resetUntil } = row;
  return { viewer, account: { bringing, stayed, emojis, mayReset: resetUntil > now } };
}
