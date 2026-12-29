import { and, eq, gt, or, sql } from 'drizzle-orm';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { roomMembers, rooms } from '../db/schema/index.ts';
import { endChannel } from '../users/notify.ts';

/** A room writes down who is in it a few seconds late; coming in is written at once. */
const JUST_NOW = 60_000;
const MOST_ROOMS = 100;

/**
 * Closes what an account still has open, in one session or in all of them. End the session in the
 * database first: a page whose connection closes tries to come back at once.
 */
export async function closeSockets(env: Env, who: { id: number; username: string }, session?: string): Promise<void> {
  const inside = await roomsWith(database(env), who, Date.now());
  const ended = await Promise.allSettled([
    endChannel(env, who.id, session),
    ...inside.map(({ id }) =>
      env.ROOMS.get(env.ROOMS.idFromName(id)).endSockets({ account: who.username, ...(session ? { session } : {}) }),
    ),
  ]);
  const failed = ended.filter((e) => e.status === 'rejected').length;
  if (failed) console.warn(JSON.stringify({ where: 'closeSockets', failed, of: ended.length }));
}

const roomsWith = (db: Db, who: { id: number; username: string }, now: number) =>
  db
    .selectDistinct({ id: rooms.id })
    .from(rooms)
    .leftJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, who.id)))
    .where(
      and(
        or(eq(rooms.ownerId, who.id), eq(roomMembers.userId, who.id)),
        or(
          sql`EXISTS (SELECT 1 FROM json_each(${rooms.now}, '$.people') WHERE value = ${who.username})`,
          gt(rooms.usedAt, now - JUST_NOW),
          gt(roomMembers.openedAt, now - JUST_NOW),
        ),
      ),
    )
    .limit(MOST_ROOMS);
