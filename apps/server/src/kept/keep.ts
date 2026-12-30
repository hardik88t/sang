import { type Ask, type FailureCode, type Half, LIMITS, type Source, type ZipFilm } from '@sang/film-jobs';
import { randomId } from '@sang/kit';
import type { KeptFilm, Viewer } from '@sang/protocol';
import type { Said } from '@sang/words';
import { sql } from 'drizzle-orm';
import { batch, change, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import type { VideoInfo } from '../db/schema/library.ts';
import type { FilmRow } from '../films/open.ts';
import { zipRow } from '../films/zipped.ts';
import { CONVERTER } from './converter.ts';
import { jobOf, stopJobs } from './jobs.ts';
import { deleteKept, fits, goesAt, isTrusted, makeWay, type Staying } from './space.ts';
import { WORDS } from './words.ts';
import { lastJob, readWork, whyItStopped } from './work.ts';

/** Someone may have this many on their way, those that wait for their turn too. */
const MOST_COMING = 50;
/** Promised to a film whose size nobody knows yet: what arrives before it asks for more. */
const FIRST_BYTES = 16 * 1024 * 1024;

const isOn = (env: Env) => Boolean(env.FILMS && env.SITE_SECRET);

/** Why this film can't be kept, whoever asks. */
function whyNever(env: Env, { kind, info }: FilmRow): Said | null {
  if (kind === 'youtube') return 'YouTube doesn’t let its videos be saved';
  if (kind === 'sang') return 'This was a copy that only Sang had, and it’s deleted';
  // It comes in pieces, which have to be put together.
  const isStream = (JSON.parse(info) as VideoInfo).format === 'hls';
  return isStream && !CONVERTER.isOn(env) ? WORDS.converter_off : null;
}

interface KeptRow extends Staying {
  id: string;
  ownerId: number | null;
  state: 'coming' | 'ready' | 'part' | 'failed';
  why: FailureCode | null;
  note: FailureCode | null;
  size: number | null;
  /** Of half a film, as JSON: `KeptFilm.half`. */
  half: string | null;
  job: string | null;
}
const readRow = async (db: Db, key: string): Promise<KeptRow | null> =>
  (
    await db.all<KeptRow>(sql`SELECT c.id, c.owner_id AS ownerId, c.state, c.why, c.note, c.file ->> '$.size' AS size, c.keep,
      CASE WHEN c.state = 'part' THEN json_object('until', c.seconds, 'pct', MIN(99, 100 * (c.half ->> '$.came')
        * (c.half ->> '$.file.chunk') / (c.half ->> '$.file.size'))) END AS half, c.until, c.since, ${isTrusted} AS trusted, ${lastJob} AS job
    FROM videos v JOIN kept c ON c.id = v.kept_id LEFT JOIN users u ON u.id = c.owner_id WHERE v.id = ${key}`)
  )[0] ?? null;

/** How it stands with Sang's own copy of a film. */
export async function keptOf(env: Env, db: Db, viewer: Viewer, film: FilmRow): Promise<KeptFilm> {
  const nothing = { why: null, bytes: null, half: null, goesAt: null, mine: false, work: null };
  if (!isOn(env)) return { state: 'off', ...nothing };
  const row = await readRow(db, film.key);
  if (!row) {
    const why = whyNever(env, film);
    return { state: why ? 'never' : 'none', ...nothing, why };
  }
  const { state } = row;
  return {
    state,
    why: words(state === 'part' ? whyItStopped(row.job) : (row.why ?? (state === 'ready' ? row.note : null))),
    bytes: row.size,
    half: row.half ? (JSON.parse(row.half) as KeptFilm['half']) : null,
    goesAt: state === 'failed' ? null : goesAt(row),
    // A copy that only Sang has goes with its film: on the admin's Storage page.
    mine: film.kind !== 'sang' && isTheirs(viewer, row),
    work: readWork(row.job, state),
  };
}
const words = (code: FailureCode | null) => code && WORDS[code];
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
  const never = whyNever(env, film);
  if (never) refuse('bad_input', never);
  const size = (JSON.parse(film.info) as VideoInfo).size ?? 0;
  if (size > LIMITS.biggest) refuse('bad_input', WORDS.film_too_big);
  const [going] = await db.all<{ n: number }>(
    sql`SELECT count(*) AS n FROM film_jobs WHERE ended_at IS NULL AND user_id = ${viewer.id}`,
  );
  if ((going?.n ?? 0) >= MOST_COMING)
    refuse('full', `You have ${MOST_COMING} films on their way already. Wait until some of them are here`);

  const { key } = film;
  const source = await sourceOf(db, film);
  const half = await halfOf(db, key);
  if (half) return goOn(env, db, viewer, key, half, source, site);
  const now = Date.now();
  // The object that has the link open does the copying.
  const { held } = JSON.parse(film.info) as VideoInfo;
  const [id, job] = [randomId(16), held && held.until > now ? held.job : randomId(16)];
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
  if (held) await db.run(sql`UPDATE videos SET info = json_remove(info, '$.held') WHERE id = ${key}`);
  try {
    await jobOf(env, job).begin({ id: job, film: id, who: String(viewer.id), ask: { kind: 'copy', source }, site });
  } catch (error) {
    await deleteKept(env, [id]);
    throw error;
  }
}

interface HalfFilm {
  id: string;
  half: Half;
}
/**
 * The half that came of a film before its link stopped: this video's own, or one whose link sent a file of the same
 * size with the same first bytes, whoever had it kept. Whoever has the file loses nothing by finishing that one.
 */
async function halfOf(db: Db, key: string): Promise<HalfFilm | null> {
  const [row] = await db.all<{ id: string; half: string }>(sql`SELECT c.id, c.half FROM videos v JOIN kept c
      ON c.state = 'part' AND CASE WHEN v.kept_id IS NOT NULL THEN c.id = v.kept_id
        ELSE v.kind = 'link' AND instr(c.print, (v.info ->> '$.version') || ':') = 1 END
    WHERE v.id = ${key} ORDER BY c.half ->> '$.came' DESC LIMIT 1`);
  return row ? { id: row.id, half: JSON.parse(row.half) as Half } : null;
}

/** Gets the rest of it, unless somebody does already. The video plays from its own link meanwhile. */
async function goOn(
  env: Env,
  db: Db,
  viewer: Viewer,
  key: string,
  { id, half }: HalfFilm,
  source: Source,
  site: string,
): Promise<void> {
  const [job, now] = [randomId(16), Date.now()];
  await batch(db, [
    change(sql`INSERT INTO film_jobs (id, film, kind, user_id, state, step, created_at, updated_at)
      SELECT ${job}, id, 'copy', ${viewer.id}, 'queued', 'carry', ${now}, ${now} FROM kept WHERE id = ${id}
        AND state = 'part' AND NOT EXISTS (SELECT 1 FROM film_jobs WHERE film = ${id} AND ended_at IS NULL)`),
    change(sql`UPDATE videos SET kept_id = (SELECT id FROM kept WHERE id = ${id})
      WHERE id = ${key} AND kept_id IS NULL`),
  ]);
  const [has] = await db.all(sql`SELECT id FROM film_jobs WHERE id = ${job}`);
  if (!has) return;
  const ask: Ask = { kind: 'copy', source, half };
  try {
    await jobOf(env, job).begin({ id: job, film: id, who: String(viewer.id), ask, site });
  } catch (error) {
    await db.run(sql`DELETE FROM film_jobs WHERE id = ${job}`);
    throw error;
  }
}

/** Stops what is being done to it, or deletes it. Getting the rest of half a film only stops: the half stays. */
export async function letGo(env: Env, db: Db, viewer: Viewer, { key }: FilmRow): Promise<void> {
  const row = await readRow(db, key);
  if (!row) return;
  if (!isTheirs(viewer, row)) refuse('not_allowed', 'Only whoever had Sang keep it, or the admin, can delete it');
  if (row.state === 'part' && (await stopJobs(env, db, row.id, 'copy'))) return;
  await deleteKept(env, [row.id]);
}
