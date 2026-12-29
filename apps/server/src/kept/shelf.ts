import type { FailureCode } from '@sang/film-jobs';
import { thumbOf } from '@sang/library';
import type { RouteChecked, routes, Site, Storage, StoredFilm, Viewer } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { batch, read } from '../core/batch.ts';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import { CONVERTER } from './converter.ts';
import { converted, HOURS } from './hours.ts';
import { librariesOf, openTo, takeFromAll } from './libraries.ts';
import { deleteKept, goesAt, isTrusted, SPACE, type Staying, taken } from './space.ts';
import { takeOffRooms, videosOf } from './tell.ts';
import { WORDS } from './words.ts';
import { lastJob, readWork, whyNotSmaller } from './work.ts';

// What Sang keeps, for the admin.

const PAGE = 100;
const LATELY_MS = 30 * 60_000;
const DAY = 24 * 3600_000;

type Asked = RouteChecked<typeof routes.storage.look>;
const ORDER: Record<NonNullable<Asked['sort']>, SQL> = {
  new: sql`c.created_at DESC`,
  old: sql`c.created_at`,
  large: sql`c.bytes DESC`,
  small: sql`c.bytes`,
  who: sql`u.username IS NULL, u.username, c.created_at DESC`,
};

interface Row extends Staying {
  id: string;
  by: string | null;
  state: StoredFilm['state'];
  why: FailureCode | null;
  bytes: number;
  addedAt: number;
  usedAt: number;
  seconds: number | null;
  job: string | null;
  libraries: number;
  key: string | null;
  title: string;
  kind: Site;
  ref: string;
  info: string;
  zip: string | null;
}

function toFilm(row: Row, now: number, converts: boolean): StoredFilm {
  const { key, state } = row;
  const work = readWork(row.job, state);
  const why = state === 'ready' ? whyNotSmaller(row.job, now) : row.why;
  return {
    id: row.id,
    by: row.by,
    film:
      key === null
        ? null
        : {
            key,
            title: row.title,
            thumb: thumbOf(row.kind, row.ref),
            length: row.seconds ?? (JSON.parse(row.info) as VideoInfo).duration ?? null,
            zip: row.zip,
          },
    state,
    why: why && WORDS[why],
    canShrink: converts && state === 'ready' && !work,
    bytes: row.bytes,
    addedAt: row.addedAt,
    goesAt: goesAt(row),
    keep: row.keep,
    libraries: row.libraries,
    // Finishing it counts as use too, so that it isn't cleared at once.
    lately: row.usedAt > (row.since ?? row.addedAt) && now - row.usedAt < LATELY_MS,
    work,
  };
}

export async function lookAtStorage(env: Env, me: Viewer, { sort = 'new', by, pinned, n = PAGE }: Asked) {
  if (!env.FILMS) refuse('off', 'This Sang keeps no films');
  const [rows, [all], people] = await batch(database(env), [
    read<Row>(sql`SELECT f.*, v.title, v.kind, v.ref, v.info, (SELECT s.name FROM source_videos sv
        JOIN sources s ON s.id = sv.source_id WHERE sv.video_id = v.id AND s.kind = 'zip' LIMIT 1) AS zip
      FROM (SELECT ROW_NUMBER() OVER (ORDER BY ${ORDER[sort]}, c.id) AS place, c.id, u.username AS by, c.state, c.why,
          c.bytes, c.keep, c.until, c.since, c.created_at AS addedAt, c.used_at AS usedAt, c.seconds,
          ${isTrusted} AS trusted, ${lastJob} AS job, (SELECT count(*) FROM (${librariesOf})) AS libraries,
          ${openTo(me)} AS key
        FROM kept c LEFT JOIN users u ON u.id = c.owner_id
        WHERE ${by === undefined ? sql`true` : sql`u.username = ${by}`}
          AND ${pinned ? sql`c.keep IN ('month', 'forever')` : sql`true`}
        ORDER BY place LIMIT ${n + 1}) f
      LEFT JOIN videos v ON v.id = f.key ORDER BY f.place`),
    read<{ total: number; used: number; sounds: number; converted: number }>(
      sql`SELECT (SELECT count(*) FROM kept) AS total, ${taken} AS used, ${converted()} AS converted,
        (SELECT COALESCE(SUM(bytes), 0) FROM sounds) AS sounds`,
    ),
    read<Storage['people'][number]>(sql`SELECT u.username AS name, SUM(a.bytes) AS bytes, SUM(a.films) AS films
      FROM (SELECT owner_id, bytes, 1 AS films FROM kept
        UNION ALL SELECT i.owner_id, s.bytes, 0 FROM sounds s JOIN items i ON i.id = s.item_id) a
      LEFT JOIN users u ON u.id = a.owner_id GROUP BY a.owner_id ORDER BY bytes DESC`),
  ]);
  const [now, converts] = [Date.now(), CONVERTER.isOn(env)];
  const answer: Storage = {
    films: rows.slice(0, n).map((row) => toFilm(row, now, converts)),
    more: rows.length > n,
    total: all?.total ?? 0,
    used: all?.used ?? 0,
    limit: SPACE.most,
    sounds: all?.sounds ?? 0,
    converting: converts ? { used: all?.converted ?? 0, limit: HOURS.month } : null,
    people,
  };
  return answer;
}

/** One of them, with what the log may say of it. */
export interface Stored {
  id: string;
  by: string | null;
  /** Null when it's someone's private film. */
  title: string | null;
}
export async function storedFilm(db: Db, me: Viewer, id: string): Promise<Stored> {
  const [row] = await db.all<Stored>(sql`SELECT f.id, f.by, v.title FROM (SELECT c.id, u.username AS by,
      ${openTo(me)} AS key FROM kept c LEFT JOIN users u ON u.id = c.owner_id WHERE c.id = ${id}) f
    LEFT JOIN videos v ON v.id = f.key`);
  return row ?? refuse('gone', 'Sang doesn’t have that copy any more');
}

/** The time counts from now. */
export async function keepFor(db: Db, id: string, keep: 'week' | 'month' | 'forever'): Promise<void> {
  const until = keep === 'forever' ? null : Date.now() + (keep === 'week' ? 7 : 30) * DAY;
  const { meta } = await db.run(sql`UPDATE kept SET keep = ${keep}, until = ${until} WHERE id = ${id}`);
  if (!meta.changes) refuse('gone', 'Sang doesn’t have that copy any more');
}

/** Out of everyone else's Library, and the copy is theirs. */
export async function makeOnlyMine(env: Env, me: Viewer, { id, title }: Stored): Promise<void> {
  if (title === null)
    refuse('not_allowed', 'It’s someone’s private film, so it can’t go in your Library. You can delete it');
  const db = database(env);
  const [videos] = await batch(db, [videosOf([id])]);
  await takeFromAll(env, videos, me);
  await db.run(sql`UPDATE kept SET owner_id = ${me.id} WHERE id = ${id}`);
}

/** The copy, and the film out of every Library. Where it's on, it stops. */
export async function deleteEverywhere(env: Env, { id }: Stored): Promise<void> {
  const [videos] = await batch(database(env), [videosOf([id])]);
  await takeFromAll(env, videos);
  await takeOffRooms(env, videos, 'the admin deleted it');
  await deleteKept(env, [id]);
}
