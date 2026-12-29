import { type Counted, makeRoom, mostFor, staysUntil } from '@sang/film-jobs';
import { type SQL, sql } from 'drizzle-orm';
import { batch, change, read, type Statement } from '../core/batch.ts';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { inList } from '../library/rows.ts';
import { jobOf, report } from './jobs.ts';
import { forgetOnlyHere, librariesOf, onlyHere, takeFromAll } from './libraries.ts';
import { nudgeNext } from './line.ts';
import { ownersOf, takeOffRooms, tellOf, videosOf } from './tell.ts';

/** The most the bucket may ever hold, in bytes. It costs money, so more than this is for the owner to say, not for code. */
export const SPACE = { most: 50e9 };

/** A file that was replaced is still there this long, for whoever is in the middle of a part of it. */
export const REPLACED_MS = 10 * 60_000;

const besidesFilms = sql`((SELECT COALESCE(SUM(bytes), 0) FROM leaving) + (SELECT COALESCE(SUM(bytes), 0) FROM sounds))`;
/** Everything there is and everything that was promised: what is still coming counts in full. */
export const taken = sql`((SELECT COALESCE(SUM(bytes), 0) FROM kept) + ${besidesFilms})`;
/**
 * Whether `more` fits for someone the admin trusts, or doesn't. Counted in the statement that takes the space, so
 * two films can never be promised the same.
 */
export const fits = (more: SQL | number, trusted: boolean): SQL =>
  sql`(${taken} + ${more} <= ${mostFor(SPACE.most, trusted)})`;

/** Takes space for a film, until it may be `need` bytes in all. False: there isn't that much, or the film is gone. */
export async function takeSpace(env: Env, film: string, need: number): Promise<boolean> {
  const db = database(env);
  const [owner] = await db.all<{ trusted: number }>(
    sql`SELECT ${isTrusted} AS trusted FROM kept c LEFT JOIN users u ON u.id = c.owner_id WHERE c.id = ${film}`,
  );
  if (!owner) return false;
  const trusted = Boolean(owner.trusted);
  const take = async () => {
    const [, [row]] = await batch(db, [
      change(sql`UPDATE kept SET bytes = ${need} WHERE id = ${film} AND bytes < ${need}
        AND ${fits(sql`${need} - bytes`, trusted)}`),
      read<{ bytes: number }>(sql`SELECT bytes FROM kept WHERE id = ${film}`),
    ]);
    return row ? row.bytes >= need : null;
  };
  const has = await take();
  if (has !== false) return has === true;
  return (await makeWay(env, need, trusted, film)) && (await take()) === true;
}

export interface Staying {
  keep: 'auto' | 'week' | 'month' | 'forever';
  until: number | null;
  since: number | null;
  trusted: number;
}
/** When a film goes by itself. Trusting someone counts at once, for the films they have already. */
export function goesAt({ keep, until, since, trusted }: Staying): number | null {
  if (keep === 'auto') return since === null ? null : staysUntil(since, Boolean(trusted));
  return keep === 'forever' ? null : until;
}
/** For a query with the row of `kept` as `c` and its owner as `u`. */
export const isTrusted = sql`COALESCE(u.trusted OR u.role = 'admin', 0)`;

/** Every kept film but `besides`, with all that decides whether it stays. */
export const filmsBesides = (besides = ''): Statement<Counted[]> => ({
  sql: sql`SELECT c.id, c.bytes AS size, c.keep, c.until, c.since, c.created_at AS createdAt, c.used_at AS usedAt,
      c.print, c.state, ${isTrusted} AS trusted, EXISTS (${librariesOf}) AS wanted,
      EXISTS (SELECT 1 FROM videos v WHERE v.kept_id = c.id AND v.kind = 'sang') AS own,
      EXISTS (SELECT 1 FROM film_jobs j WHERE j.film = c.id AND j.ended_at IS NULL)
      OR EXISTS (SELECT 1 FROM film_jobs j WHERE j.of = c.id AND j.ended_at IS NULL) AS busy
    FROM kept c LEFT JOIN users u ON u.id = c.owner_id WHERE c.id <> ${besides}`,
  result: ({ results }) =>
    (results as unknown as FilmRow[]).map((row) => ({
      id: row.id,
      size: row.size,
      trusted: Boolean(row.trusted),
      // One that's nowhere else, and that they took out of their Library, is one they don't want any more.
      pinned: (row.keep === 'month' || row.keep === 'forever') && !(row.own && !row.wanted),
      until: goesAt(row),
      since: row.since ?? row.createdAt,
      usedAt: row.usedAt,
      busy: Boolean(row.busy),
      print: row.print,
      failed: row.state === 'failed',
      wanted: Boolean(row.wanted),
    })),
});
interface FilmRow extends Staying {
  id: string;
  size: number;
  createdAt: number;
  usedAt: number;
  print: string | null;
  state: string;
  busy: number;
  wanted: number;
  own: number;
}

/**
 * Deletes what may go: films whose time is over, and from half full on the oldest too (`makeRoom` has the rules).
 * False when `need` more bytes don't fit even so. `trusted`: whose film it's for. `film`: itself, which stays.
 */
export async function makeWay(env: Env, need = 0, trusted = true, film = ''): Promise<boolean> {
  await eraseLeft(env);
  const [films, [others]] = await batch(database(env), [
    filmsBesides(film),
    read<{ bytes: number }>(sql`SELECT ${besidesFilms} AS bytes`),
  ]);
  const wanted = need + (others?.bytes ?? 0);
  const { go, fits: fit } = makeRoom(films, { limit: SPACE.most, need: wanted, now: Date.now(), trusted });
  await deleteKept(env, go);
  return fit;
}

/**
 * Deletes kept films and all they are made of. Their videos stay, and play from their own links again, but for those
 * that have none.
 */
export async function deleteKept(env: Env, gone: readonly string[]): Promise<void> {
  if (!gone.length) return;
  const db = database(env);
  // A smaller one that is still being made of one of them never comes now.
  const half = await db.all<{ film: string }>(
    sql`SELECT film FROM film_jobs WHERE of IN ${inList(gone)} AND ended_at IS NULL`,
  );
  const ids = [...new Set([...gone, ...half.map(({ film }) => film)])];
  const which = inList(ids);
  const [videos, own, jobs, owners] = await batch(db, [
    videosOf(ids),
    onlyHere(ids),
    read<{ id: string }>(sql`SELECT id FROM film_jobs WHERE film IN ${which} OR of IN ${which}`),
    ownersOf(ids),
  ]);
  // One that can't be reached finds out by itself that its film is gone, and clears up.
  await Promise.all(jobs.map(({ id }) => jobOf(env, id).drop().catch(report('drop'))));
  if (own.length) {
    await takeFromAll(env, own);
    await takeOffRooms(env, own, 'its copy was deleted');
  }
  await batch(db, [
    change(sql`DELETE FROM kept WHERE id IN ${which}`),
    change(sql`DELETE FROM film_jobs WHERE film IN ${which} OR of IN ${which}`),
    forgetOnlyHere(ids),
  ]);
  await eraseLeft(env);
  if (jobs.length) await nudgeNext(env);
  await tellOf(env, videos, owners);
}

/** Erases the files nobody needs any more. Their space counts as taken until then. */
export async function eraseLeft(env: Env): Promise<void> {
  const db = database(env);
  const due = await db.all<{ name: string }>(sql`SELECT name FROM leaving WHERE at <= ${Date.now()} LIMIT 100`);
  for (const { name } of due) {
    if (env.FILMS) await erase(env.FILMS, name);
    await db.run(sql`DELETE FROM leaving WHERE name = ${name}`);
  }
}

/** An object, and all that is in the folder of that name. */
export async function erase(bucket: R2Bucket, name: string): Promise<void> {
  await bucket.delete(name);
  for (;;) {
    const { objects } = await bucket.list({ prefix: `${name}/` });
    if (!objects.length) return;
    await bucket.delete(objects.map(({ key }) => key));
  }
}
