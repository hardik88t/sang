import { type SQL, sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import type { Context } from '../core/implement.ts';
import { notify } from '../users/notify.ts';

type Asked = Pick<Context, 'env' | 'later'>;

/** Their other pages look again. */
export const libraryChanged = ({ env, later }: Asked, ...userIds: readonly number[]) =>
  later(Promise.all(userIds.map((id) => notify(env, id, { t: 'library.changed', rev: Date.now() }))));

/** Who is in these rooms, as their lobby has it. */
const inside = async (db: Db, which: SQL): Promise<number[]> =>
  (
    await db.all<{ id: number }>(sql`SELECT DISTINCT u.id FROM rooms r JOIN json_each(r.now, '$.people') inside
      JOIN users u ON u.username = inside.value WHERE ${which}`)
  ).map(({ id }) => id);
export const peopleIn = (db: Db, roomId: string) => inside(db, sql`r.id = ${roomId}`);

/** Whose pages show a playlist right now: its owner's, and those of everyone in a room it was chosen for. */
export const whoShows = async (db: Db, list: { id: string; ownerId: number }): Promise<number[]> => [
  ...new Set([
    list.ownerId,
    ...(await inside(
      db,
      sql`r.chosen AND r.id IN (SELECT room_id FROM room_playlists WHERE playlist_id = ${list.id})`,
    )),
  ]),
];
export const playlistChanged = (ctx: Asked & { db: Db }, list: { id: string; ownerId: number }) =>
  ctx.later(whoShows(ctx.db, list).then((ids) => libraryChanged(ctx, ...ids)));
