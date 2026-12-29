import { type FailureCode, isOver, type JobState, LIMITS, type Source, type Step, type ZipFilm } from '@sang/film-jobs';
import { randomId } from '@sang/kit';
import type { FilmWork, KeptFilm, Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { batch, change, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import type { FilmRow } from '../films/open.ts';
import { zipRow } from '../films/zipped.ts';
import { jobOf } from './jobs.ts';
import { deleteKept, fits, goesAt, isTrusted, makeWay, type Staying } from './space.ts';
import { WORDS } from './words.ts';

/** Someone may have this many on their way, those that wait for their turn too. */
const MOST_COMING = 20;
/** Promised to a film whose size nobody knows yet: what arrives before it asks for more. */
const FIRST_BYTES = 16 * 1024 * 1024;

const isOn = (env: Env) => Boolean(env.FILMS && env.SITE_SECRET);

/** Why this film can't be kept, whoever asks. */
function whyNever({ kind, info }: FilmRow): string | null {
  if (kind === 'youtube') return 'YouTube doesn’t let its videos be saved';
  // It comes in pieces, which have to be put together.
  return (JSON.parse(info) as VideoInfo).format === 'hls' ? WORDS.converter_off : null;
}

interface KeptRow extends Staying {
  id: string;
  ownerId: number | null;
  state: 'coming' | 'ready' | 'part' | 'failed';
  why: FailureCode | null;
  size: number | null;
}
const readRow = async (db: Db, key: string): Promise<KeptRow | null> =>
  (
    await db.all<KeptRow>(sql`SELECT c.id, c.owner_id AS ownerId, c.state, c.why, c.file ->> '$.size' AS size, c.keep,
      c.until, c.since, ${isTrusted} AS trusted
    FROM videos v JOIN kept c ON c.id = v.kept_id LEFT JOIN users u ON u.id = c.owner_id WHERE v.id = ${key}`)
  )[0] ?? null;

const DOING: Partial<Record<Step, FilmWork['doing']>> = {
  open: 'copy',
  carry: 'copy',
  pull: 'copy',
  inflate: 'copy',
  stream: 'copy',
  unpack: 'unpack',
};
interface JobRow {
  kind: string;
  state: JobState;
  step: Step;
  pct: number;
  place: number;
}
/** What is being done to it now. A copy that's here only has to tidy up after itself. */
async function workOn(db: Db, { id: film, state }: KeptRow): Promise<FilmWork | null> {
  const [job] = await db.all<JobRow>(sql`SELECT j.kind, j.state, j.step, j.pct,
      (SELECT count(*) FROM film_jobs q WHERE q.ended_at IS NULL AND q.user_id = j.user_id AND q.kind = j.kind
        AND q.state = 'queued' AND q.created_at <= j.created_at) AS place
    FROM film_jobs j WHERE j.film = ${film} ORDER BY j.created_at DESC LIMIT 1`);
  if (!job || isOver(job.state) || (job.kind === 'copy' && state === 'ready')) return null;
  return {
    state: job.state as FilmWork['state'],
    doing: job.kind === 'shrink' ? 'shrink' : (DOING[job.step] ?? 'convert'),
    pct: job.pct,
    place: job.state === 'queued' ? job.place : null,
  };
}

/** How it stands with Sang's own copy of a film. */
export async function keptOf(env: Env, db: Db, viewer: Viewer, film: FilmRow): Promise<KeptFilm> {
  const nothing = { why: null, bytes: null, goesAt: null, mine: false, work: null };
  if (!isOn(env)) return { state: 'off', ...nothing };
  const row = await readRow(db, film.key);
  if (!row) {
    const why = whyNever(film);
    return { state: why ? 'never' : 'none', ...nothing, why };
  }
  return {
    state: row.state,
    why: row.why && WORDS[row.why],
    bytes: row.size,
    goesAt: row.state === 'failed' ? null : goesAt(row),
    mine: isTheirs(viewer, row),
    work: await workOn(db, row),
  };
}
const isTheirs = (viewer: Viewer, { ownerId }: KeptRow) => ownerId === viewer.id || viewer.role === 'admin';

async function sourceOf(db: Db, { key, kind, ref }: FilmRow): Promise<Source> {
  if (kind === 'drive') return { kind, id: ref };
  if (kind === 'link') return { kind, url: ref };
  const [[zip]] = await batch(db, [zipRow(key)]);
  if (!zip) return refuse('gone', 'That zip isn’t there any more');
  return { kind: 'entry', url: zip.link, film: JSON.parse(zip.entry) as ZipFilm };
}

/** Starts keeping a film. When it's here or on its way already, whoever asked first, that's the one. */
export async function keepFilm(env: Env, db: Db, viewer: Viewer, film: FilmRow, site: string): Promise<void> {
  if (!isOn(env)) refuse('off', 'This Sang keeps no films');
  const never = whyNever(film);
  if (never) refuse('bad_input', never);
  const size = (JSON.parse(film.info) as VideoInfo).size ?? 0;
  if (size > LIMITS.biggest) refuse('bad_input', WORDS.film_too_big);
  const [going] = await db.all<{ n: number }>(
    sql`SELECT count(*) AS n FROM film_jobs WHERE ended_at IS NULL AND user_id = ${viewer.id}`,
  );
  if ((going?.n ?? 0) >= MOST_COMING)
    refuse('full', `You have ${MOST_COMING} films on their way already. Wait until some of them are here`);

  const { key } = film;
  const [id, job, now] = [randomId(16), randomId(16), Date.now()];
  const source = await sourceOf(db, film);
  const trusted = viewer.trusted || viewer.role === 'admin';
  const need = Math.max(size, FIRST_BYTES);
  const put = async () => {
    const [, , , , [has]] = await batch(db, [
      change(sql`DELETE FROM kept WHERE state = 'failed' AND id = (SELECT kept_id FROM videos WHERE id = ${key})`),
      change(sql`INSERT INTO kept (id, owner_id, state, bytes, created_at, used_at)
        SELECT ${id}, ${viewer.id}, 'coming', ${need}, ${now}, ${now} FROM videos
        WHERE id = ${key} AND kept_id IS NULL AND ${fits(need, trusted)}`),
      change(sql`INSERT INTO film_jobs (id, film, kind, user_id, state, step, created_at, updated_at)
        SELECT ${job}, id, 'copy', ${viewer.id}, 'queued', 'open', ${now}, ${now} FROM kept WHERE id = ${id}`),
      change(
        sql`UPDATE videos SET kept_id = (SELECT id FROM kept WHERE id = ${id}) WHERE id = ${key} AND kept_id IS NULL`,
      ),
      read<{ id: string | null }>(sql`SELECT kept_id AS id FROM videos WHERE id = ${key}`),
    ]);
    return has?.id ?? null;
  };
  const has = (await put()) ?? ((await makeWay(env, need, trusted)) ? await put() : null);
  if (!has) refuse('full', WORDS.storage_full);
  if (has !== id) return;
  try {
    await jobOf(env, job).begin({ id: job, film: id, who: String(viewer.id), ask: { kind: 'copy', source }, site });
  } catch (error) {
    await deleteKept(env, [id]);
    throw error;
  }
}

/** Stops what is being done to it, or deletes it. */
export async function letGo(env: Env, db: Db, viewer: Viewer, { key }: FilmRow): Promise<void> {
  const row = await readRow(db, key);
  if (!row) return;
  if (!isTheirs(viewer, row)) refuse('not_allowed', 'Only whoever had Sang keep it, or the admin, can delete it');
  await deleteKept(env, [row.id]);
}
