import type { Said } from '@sang/words';
import { type SQL, sql } from 'drizzle-orm';
import { batch, read, type Statement } from '../core/batch.ts';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { newsOf } from '../films/mime.ts';
import { inList } from '../library/rows.ts';
import { notify } from '../users/notify.ts';
import { keptFile } from './files.ts';

/** One column, `id`. */
export const ids = <T>(query: SQL): Statement<T[]> => ({
  sql: query,
  result: ({ results }) => (results as { id: T }[]).map(({ id }) => id),
});
/** The videos that kept films stand for. */
export const videosOf = (films: readonly string[]) =>
  ids<string>(sql`SELECT id FROM videos WHERE kept_id IN ${inList(films)}`);
/** Who asked for them. */
export const ownersOf = (films: readonly string[]) =>
  ids<number>(sql`SELECT DISTINCT owner_id AS id FROM kept WHERE id IN ${inList(films)} AND owner_id IS NOT NULL`);

/** The open pages of these people look again: something is being done to a film they asked for. */
export const tellPeople = async (env: Env, videos: readonly string[], people: readonly number[]) => {
  await Promise.all(people.flatMap((id) => videos.map((key) => notify(env, id, { t: 'film.changed', key }))));
};

/** Rooms these videos are on in now. */
const roomsWith = (videos: readonly string[]) =>
  read<{ id: string; key: string }>(sql`SELECT id, now ->> '$.film.key' AS key FROM rooms
    WHERE now ->> '$.film.key' IN ${inList(videos)}`);
const roomOf = (env: Env, id: string) => env.ROOMS.get(env.ROOMS.idFromName(id));

/** Stops these videos wherever they're on, and says why there. */
export async function takeOffRooms(env: Env, videos: readonly string[], why: Said): Promise<void> {
  const [rooms] = await batch(database(env), [roomsWith(videos)]);
  await Promise.all(rooms.map(({ id, key }) => roomOf(env, id).takeOff(key, why)));
}

/** Tells them, and these videos play from somewhere else now: rooms that have one on go on there at the same second. */
export async function tellOf(env: Env, videos: readonly string[], people: readonly number[]): Promise<void> {
  if (!videos.length) return;
  const [films, rooms] = await batch(database(env), [
    read<{ key: string; info: string; kept: string | null }>(sql`SELECT v.id AS key, v.info, ${keptFile} AS kept
      FROM videos v LEFT JOIN kept c ON c.id = v.kept_id WHERE v.id IN ${inList(videos)}`),
    roomsWith(videos),
  ]);
  const news = new Map(films.map((film) => [film.key, newsOf(film)]));
  await Promise.all([
    ...rooms.flatMap(({ id, key }) => {
      const about = news.get(key);
      return about ? [roomOf(env, id).renewFilm({ key, until: null, ...about })] : [];
    }),
    tellPeople(env, videos, people),
  ]);
}
