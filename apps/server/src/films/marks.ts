// The places someone marked in a film. Nobody else ever sees them, so their own rows need no other permission.
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import { marks } from '../db/schema/index.ts';

/** In one film. */
const MOST = 200;
const own = (userId: number, key: string) => and(eq(marks.userId, userId), eq(marks.videoId, key));

export async function marksIn(db: Db, userId: number, key: string): Promise<number[]> {
  const rows = await db
    .select({ at: marks.at })
    .from(marks)
    .where(own(userId, key))
    .orderBy(asc(marks.at))
    .limit(MOST);
  return rows.map((row) => row.at);
}

export const putMark = (db: Db, userId: number, key: string, at: number) =>
  db.run(sql`INSERT INTO marks (user_id, video_id, at) SELECT ${userId}, ${key}, ${Math.floor(at)}
    WHERE (SELECT COUNT(*) FROM marks WHERE user_id = ${userId} AND video_id = ${key}) < ${MOST}
    ON CONFLICT DO NOTHING`);

export const takeMark = (db: Db, userId: number, key: string, at: number) =>
  db.delete(marks).where(and(own(userId, key), eq(marks.at, Math.floor(at))));
