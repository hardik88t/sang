import type { Asks, RouteChecked, routes, Viewer } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import { batch, change } from '../core/batch.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { each, inList } from '../library/rows.ts';

/** From here on it counts as watched: what's left are the credits. */
export const WATCHED = 0.9;

interface Place {
  key: string;
  at: number;
  length?: number | null | undefined;
  when: number;
}

/** Where some people are in a film. `who` gives their ids. What's older than what is known changes nothing. */
const save = ({ key, at, length, when }: Place, who: SQL, may: SQL): SQL => {
  const total = sql`COALESCE(excluded.duration, progress.duration)`;
  return sql`INSERT INTO progress (user_id, video_id, position, duration, watched, played_at, updated_at)
    SELECT u.id, v.id, ${Math.floor(at)}, ${length ? Math.round(length) : null},
      ${length && at / length >= WATCHED ? 1 : 0}, ${when}, ${when}
    FROM users u JOIN videos v ON v.id = ${key} WHERE u.id IN (${who}) AND ${may}
    ON CONFLICT (user_id, video_id) DO UPDATE SET position = excluded.position, duration = ${total},
      watched = COALESCE(excluded.position >= ${WATCHED} * ${total}, 0),
      played_at = excluded.played_at, updated_at = excluded.updated_at
    WHERE excluded.updated_at >= progress.updated_at AND NOT progress.forgotten`;
};
/** It plays, so whatever was wrong with it is over. Unless it's the half that Sang has, because its link is dead. */
const plays = (key: string) => sql`UPDATE videos SET fails = 0 WHERE id = ${key} AND fails > 0
  AND NOT EXISTS (SELECT 1 FROM kept WHERE id = videos.kept_id AND state = 'part')`;

/** From someone's own page. Only for a film they may see: a place in it puts it in their history. */
export async function saveOwnProgress(db: Db, me: Viewer, input: RouteChecked<typeof routes.films.progress>) {
  const when = Math.min(input.when ?? Date.now(), Date.now());
  await batch(db, [change(save({ ...input, when }, sql`SELECT ${me.id}`, openVideo(me))), change(plays(input.key))]);
}

/** From a room, for everyone who is watching there. */
export async function saveRoomProgress(env: Env, { accounts, key, at, length }: Asks['progress.save']['in']) {
  const who = sql`SELECT id FROM users WHERE username IN ${inList(accounts)}`;
  await batch(database(env), [change(save({ key, at, length, when: Date.now() }, who, sql`true`)), change(plays(key))]);
  return undefined;
}

/** By hand. Only for videos they may see. */
export async function markWatched(db: Db, me: Viewer, keys: readonly string[], watched: boolean) {
  const now = Date.now();
  if (watched) {
    await db.run(sql`INSERT INTO progress (user_id, video_id, watched, updated_at)
      SELECT ${me.id}, v.id, 1, ${now} FROM ${each([...new Set(keys)])} k JOIN videos v ON v.id = k.value
      WHERE ${openVideo(me)}
      ON CONFLICT (user_id, video_id) DO UPDATE SET watched = 1, forgotten = 0, updated_at = excluded.updated_at`);
    return;
  }
  const mine = sql`user_id = ${me.id} AND video_id IN ${inList(keys)}`;
  await batch(db, [
    change(sql`DELETE FROM progress WHERE ${mine} AND played_at IS NULL AND NOT forgotten`),
    // Someone who was at the credits starts over; anyone else goes on from where they were.
    change(sql`UPDATE progress SET watched = 0, updated_at = ${now},
      position = CASE WHEN position >= ${WATCHED} * duration THEN 0 ELSE position END WHERE ${mine}`),
  ]);
}

/** Out of their history, with the place they were at. A room that still plays it doesn't bring it back. */
export const forgetPlayed = (userId: number, keys: readonly string[]): SQL =>
  sql`UPDATE progress SET forgotten = 1, played_at = NULL, position = 0, duration = NULL, watched = 0,
    updated_at = ${Date.now()} WHERE user_id = ${userId} AND video_id IN ${inList(keys)}`;
/** They open it again, so it counts again. */
export const playsAgain = (userId: number, key: string): SQL =>
  sql`DELETE FROM progress WHERE user_id = ${userId} AND video_id = ${key} AND forgotten`;
