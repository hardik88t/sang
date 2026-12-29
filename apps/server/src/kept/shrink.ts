import { effortOf, type FilmFacts, type Goal } from '@sang/film-jobs';
import { randomId } from '@sang/kit';
import type { Smaller, Viewer, Ways } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { batch, change } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import { CONVERTER } from './converter.ts';
import { HOURS, usedThisMonth } from './hours.ts';
import { jobOf } from './jobs.ts';
import { openTo } from './libraries.ts';
import { deleteKept, fits, makeWay } from './space.ts';
import { WORDS } from './words.ts';

// Making a kept film smaller, for the admin: in its place, or as a second film of their own.

/** Promised to a second film before anything of it is there. It asks for more as it grows. */
const FIRST_BYTES = 16 * 1024 * 1024;

const TO: { to: Smaller; suits(film: { bytes: number; height: number | null }): boolean }[] = [
  { to: { height: 720, everywhere: false }, suits: ({ height }) => !height || height > 480 },
  { to: { height: 1080, everywhere: false }, suits: ({ height }) => !height || height > 720 },
  { to: { height: 480, everywhere: false }, suits: () => true },
  { to: { height: 720, everywhere: true }, suits: ({ height }) => !height || height > 480 },
  { to: { most: 3e9 }, suits: ({ bytes }) => bytes > 3e9 },
  { to: { most: 2e9 }, suits: ({ bytes }) => bytes > 2e9 },
];

const goalOf = (to: Smaller, bytes: number): Goal =>
  'most' in to ? { everywhere: true, most: to.most } : { ...to, most: bytes };
const nameOf = (to: Smaller) => ('most' in to ? `${to.most / 1e9} GB` : `${to.height}p`);

interface Film {
  id: string;
  state: string;
  file: FilmFacts['file'] | null;
  captions: FilmFacts['captions'] | null;
  seconds: number | null;
  height: number | null;
  /** What the admin calls it. Null when it's someone's private film. */
  title: string | null;
}
async function finished(env: Env, db: Db, me: Viewer, id: string) {
  if (!CONVERTER.isOn(env)) refuse('off', 'This Sang can’t convert films');
  const [row] = await db.all<{ film: string }>(sql`SELECT json_object('id', f.id, 'state', f.state,
      'file', json(f.file), 'captions', json(f.captions), 'seconds', f.seconds, 'height', f.height,
      'title', COALESCE(i.title, v.title)) AS film
    FROM (SELECT c.*, ${openTo(me)} AS key FROM kept c WHERE c.id = ${id}) f LEFT JOIN videos v ON v.id = f.key
    LEFT JOIN items i ON i.video_id = v.id AND i.owner_id = ${me.id}`);
  const film = row ? (JSON.parse(row.film) as Film) : refuse('gone', 'Sang doesn’t have that copy any more');
  if (film.state !== 'ready' || !film.file) return refuse('bad_input', 'Only a finished copy can be made smaller');
  return { ...film, file: film.file };
}

/** Seconds of converting that are left for making pictures again. */
const leftOf = async (db: Db) => Math.max(0, HOURS.month * HOURS.share - (await usedThisMonth(db)));

export async function waysFor(env: Env, db: Db, me: Viewer, id: string): Promise<Ways> {
  const { file, height, seconds, title } = await finished(env, db, me, id);
  const bytes = file.size;
  return {
    bytes,
    ways: TO.filter(({ suits }) => suits({ bytes, height })).map(({ to }) => ({
      to,
      seconds: effortOf(goalOf(to, bytes), { seconds: seconds ?? 0, height }),
    })),
    left: Math.floor(await leftOf(db)),
    both: title !== null,
  };
}

/** Starts it. One film is only made smaller once at a time, because the first one done takes the other's away. */
export async function shrink(
  env: Env,
  db: Db,
  me: Viewer,
  { id, to, both }: { id: string; to: Smaller; both: boolean },
  site: string,
): Promise<void> {
  const { file, captions, title, seconds, height } = await finished(env, db, me, id);
  if (both && title === null)
    refuse('not_allowed', 'It’s someone’s private film, so it can’t go in your Library. It can only be replaced');
  const goal = goalOf(to, file.size);
  if ('most' in to && file.size <= to.most) refuse('bad_input', WORDS.no_smaller);
  if (effortOf(goal, { seconds: seconds ?? 0, height }) > (await leftOf(db)))
    refuse('full', 'There isn’t enough time for converting left this month');

  const [job, film, now] = [randomId(16), both ? randomId(16) : id, Date.now()];
  const isFree = sql`NOT EXISTS (SELECT 1 FROM film_jobs WHERE (film = ${id} OR of = ${id}) AND ended_at IS NULL)`;
  if (both && !(await makeWay(env, FIRST_BYTES, true, id))) refuse('full', WORDS.storage_full);
  const second = [
    change(sql`INSERT INTO kept (id, owner_id, state, bytes, keep, created_at, used_at)
      SELECT ${film}, ${me.id}, 'coming', ${FIRST_BYTES}, 'forever', ${now}, ${now}
      WHERE ${isFree} AND ${fits(FIRST_BYTES, true)}`),
    change(sql`INSERT INTO videos (id, kind, ref, title, created_at, kept_id)
      SELECT ${randomId(16)}, 'sang', id, ${`${title} (${nameOf(to)})`}, ${now}, id FROM kept WHERE id = ${film}`),
  ];
  await batch(db, [
    ...(both ? second : []),
    change(sql`INSERT INTO film_jobs (id, film, of, kind, user_id, state, step, created_at, updated_at)
      SELECT ${job}, id, ${both ? id : null}, 'shrink', ${me.id}, 'queued', 'look', ${now}, ${now} FROM kept
      WHERE id = ${film} AND ${isFree}`),
  ]);
  const [has] = await db.all(sql`SELECT id FROM film_jobs WHERE id = ${job}`);
  if (!has) refuse('taken', 'Something is being made of this copy already. Try again when that’s done');
  try {
    const ask = { kind: 'shrink' as const, of: id, from: file, goal, captions: captions ?? [] };
    await jobOf(env, job).begin({ id: job, film, who: String(me.id), ask, site });
  } catch (error) {
    if (both) await deleteKept(env, [film]);
    else await db.run(sql`DELETE FROM film_jobs WHERE id = ${job}`);
    throw error;
  }
}

/** The film stays as it was. A second one that was on its way goes. */
export async function stopShrink(env: Env, db: Db, id: string): Promise<void> {
  const jobs = await db.all<{ id: string }>(
    sql`SELECT id FROM film_jobs WHERE film = ${id} AND kind = 'shrink' AND ended_at IS NULL`,
  );
  for (const job of jobs) await jobOf(env, job.id).cancel();
}
