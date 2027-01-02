import { oneEmoji } from '@sang/moments/emojis';
import type { OwnEmojis } from '@sang/protocol';
import { and, eq } from 'drizzle-orm';
import type { LiveSang, LiveSession, NotLet } from '../bring/live.ts';
import type { Db } from '../core/db.ts';
import { refuse } from '../core/errors.ts';
import { links, sessions, users } from '../db/schema/index.ts';
import { giveBackTry, takeTry } from '../limits/attempts.ts';
import { checkPassword, hashPassword } from './password.ts';
import { endOtherSessions } from './sessions.ts';

// What people do to their own account.

/**
 * Is this their password? Counted like a sign-in: a page left open must not be a
 * way to guess it. A number is how long to wait, in ms.
 */
export async function isOwnPassword(
  db: Db,
  who: { id: number; username: string },
  password: string,
  address: string,
  now: number,
) {
  const wait = await takeTry(db, who.username, address, now);
  if (wait > 0) return wait;
  const [row] = await db.select({ passHash: users.passHash }).from(users).where(eq(users.id, who.id));
  const right = await checkPassword(password, row?.passHash ?? null);
  if (right) await giveBackTry(db, who.username, address, now);
  return right;
}

/** Signs in on the Sang before this one with the password typed for there. Counted here like a sign-in, too. */
export async function signInThere(
  db: Db,
  live: LiveSang,
  username: string,
  password: string,
  address: string,
  now: number,
): Promise<LiveSession | NotLet> {
  const ms = await takeTry(db, username, address, now);
  if (ms > 0) return { why: 'wait', ms };
  const there = await live.signIn(username, password, address);
  if (!('why' in there)) await giveBackTry(db, username, address, now);
  return there;
}

/** Sets a new password and ends every other session; says which, so their sockets can be closed. */
export async function setPassword(db: Db, userId: number, password: string, here: string): Promise<{ id: string }[]> {
  const passHash = await hashPassword(password);
  const [, , , ended] = await db.batch([
    db.update(users).set({ passHash }).where(eq(users.id, userId)),
    db.update(sessions).set({ resetUntil: 0 }).where(eq(sessions.userId, userId)),
    db.delete(links).where(and(eq(links.userId, userId), eq(links.kind, 'signin'))),
    endOtherSessions(db, userId, here),
  ]);
  return ended;
}

/** Their reactions, for all their devices. What isn't an emoji is left out, and so is one that's on but not in the list. */
export async function keepEmojis(db: Db, userId: number, { on, list, had, at }: OwnEmojis & { at: number }) {
  const all = [...new Set(list.filter((e) => oneEmoji(e) === e))];
  const some = all.filter((e) => on.includes(e));
  if (!some.length) refuse('bad_input', 'The bar keeps at least one emoji');
  await db
    .update(users)
    .set({ emojis: { on: some, list: all, had, at } })
    .where(eq(users.id, userId));
}
