import { randomId } from '@sang/kit';
import type { LinkIs } from '@sang/protocol';
import { and, desc, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../core/db.ts';
import { links, users } from '../db/schema/index.ts';
import { hashWord, isWord, newWord } from './words.ts';

// One-use links: an invite makes an account, a sign-in link opens one. The word in them stands
// after the #, so no server or log ever gets it with the page's address, and only its hash is kept:
// a link is shown once, when it's made.
export const LINK_LASTS = 24 * 60 * 60_000;
const maker = alias(users, 'maker');
const PAGE = { invite: '/invite', signin: '/signin' } as const;

async function makeLink(
  db: Db,
  of: { kind: 'invite' | 'signin'; userId: number | null; createdBy: number },
  now: number,
) {
  const word = newWord();
  const row = { ...of, tokenHash: await hashWord(word), id: randomId(12), createdAt: now, expiresAt: now + LINK_LASTS };
  await db.insert(links).values(row);
  return { id: row.id, path: `${PAGE[of.kind]}#${word}`, expiresAt: row.expiresAt };
}

export const makeInvite = (db: Db, createdBy: number, now: number) =>
  makeLink(db, { kind: 'invite', userId: null, createdBy }, now);

/** Null for an admin's account, or one that's gone: whoever got hold of an admin's link would run Sang. */
export async function makeSigninLink(db: Db, userId: number, createdBy: number, now: number) {
  const [who] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return who?.role === 'user' ? makeLink(db, { kind: 'signin', userId, createdBy }, now) : null;
}

/** What a link is for, without using it up: chat apps open links too, to show a preview. */
export async function lookAtLink(db: Db, word: string, now: number): Promise<LinkIs> {
  if (!isWord(word)) return { is: 'unknown' };
  const [row] = await db
    .select({
      kind: links.kind,
      usedAt: links.usedAt,
      expiresAt: links.expiresAt,
      username: users.username,
      by: maker.username,
      role: users.role,
    })
    .from(links)
    .leftJoin(users, eq(users.id, links.userId))
    .innerJoin(maker, eq(maker.id, links.createdBy))
    .where(eq(links.tokenHash, await hashWord(word)));
  if (!row) return { is: 'unknown' };
  if (row.usedAt !== null) return { is: 'used' };
  if (row.expiresAt <= now) return { is: 'expired' };
  if (row.kind === 'invite') return { is: 'invite', from: row.by };
  // Someone who became an admin after their link was made signs in with their password.
  return row.username && row.role === 'user' ? { is: 'signin', username: row.username } : { is: 'unknown' };
}

/** Uses a sign-in link up and says whose it was. Two taps at once: only one gets an answer. */
export async function takeSigninLink(db: Db, word: string, now: number): Promise<number | null> {
  if (!isWord(word)) return null;
  const [row] = await db
    .update(links)
    .set({ usedAt: now })
    .where(
      and(
        eq(links.tokenHash, await hashWord(word)),
        eq(links.kind, 'signin'),
        isNull(links.usedAt),
        gt(links.expiresAt, now),
        inArray(links.userId, db.select({ id: users.id }).from(users).where(eq(users.role, 'user'))),
      ),
    )
    .returning({ userId: links.userId });
  return row?.userId ?? null;
}

/** Invites that still work, newest first. Their links can't be shown again, only ended. */
export const openInvites = (db: Db, now: number) =>
  db
    .select({ id: links.id, by: users.username, createdAt: links.createdAt, expiresAt: links.expiresAt })
    .from(links)
    .innerJoin(users, eq(users.id, links.createdBy))
    .where(and(eq(links.kind, 'invite'), isNull(links.usedAt), gt(links.expiresAt, now)))
    .orderBy(desc(links.createdAt));

export async function endInvite(db: Db, id: string): Promise<boolean> {
  const ended = await db
    .delete(links)
    .where(and(eq(links.id, id), eq(links.kind, 'invite'), isNull(links.usedAt)))
    .returning({ id: links.id });
  return ended.length === 1;
}

export const sweepLinks = (db: Db, now: number) => db.delete(links).where(lte(links.expiresAt, now));
