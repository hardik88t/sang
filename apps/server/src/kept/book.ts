import type { Book, FilmFacts, JobNote } from '@sang/film-jobs';
import { eq, type SQL, sql } from 'drizzle-orm';
import { batch, change, read } from '../core/batch.ts';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { kept } from '../db/schema/index.ts';
import { inList } from '../library/rows.ts';
import { keep } from '../library/videos.ts';
import { count, HOURS, usedThisMonth } from './hours.ts';
import { jobOf, report } from './jobs.ts';
import { forgetOnlyHere, onlyHere } from './libraries.ts';
import { nudgeNext, takePlace } from './line.ts';
import { eraseLeft, REPLACED_MS, takeSpace } from './space.ts';
import { ownersOf, tellOf, tellPeople, videosOf } from './tell.ts';

type Files = Pick<FilmFacts, 'file' | 'poster' | 'captions' | 'half'>;
type Row = { [K in keyof Files]: Files[K] | null };

/** The files a film is made of, each with its size as far as that's known. */
export const filesOf = ({ file, poster, captions, half }: Row): Map<string, number> =>
  new Map([
    ...(file ? [[file.base, file.size] as const] : []),
    ...(half ? [[half.file.base, half.came * half.file.chunk] as const] : []),
    ...(half?.tail ? [[half.tail.file.base, half.tail.file.size] as const] : []),
    ...(poster ? [[poster, 0] as const] : []),
    ...(captions ?? []).map(({ key }) => [key, 0] as const),
  ]);

/** What a film takes once nothing is made of it any more. Pictures and captions are small: a megabyte for all. */
const OWN_BYTES = sql`COALESCE(file ->> '$.size', 0) + COALESCE((half ->> '$.came') * (half ->> '$.file.chunk'), 0)
  + COALESCE(half ->> '$.tail.file.size', 0)
  + CASE WHEN poster IS NOT NULL OR json_array_length(COALESCE(captions, '[]')) > 0 THEN 1000000 ELSE 0 END`;

/** The row of a job as its object tells it. */
const noted = (
  job: JobNote,
): SQL => sql`UPDATE film_jobs SET state = ${job.state}, step = ${job.step}, pct = ${job.pct},
  why = ${job.why}, detail = ${job.detail}, wake_at = ${job.wakeAt}, can_go_on = ${job.canGoOn ? 1 : 0},
  started_at = ${job.startedAt}, ended_at = ${job.endedAt}, updated_at = ${Date.now()} WHERE id = ${job.id}`;

/** The database's side of film jobs, for one job's object. `packages/film-jobs/src/book.ts` says what each does. */
export function bookOf(env: Env): Book {
  const db = database(env);
  /** The state this object told last. */
  let told = '';

  return {
    admit: (job) => takePlace(db, job),

    async note(job) {
      await db.run(noted(job));
      if (job.state === told) return;
      told = job.state;
      const [videos] = await batch(db, [videosOf([job.film])]);
      await tellPeople(env, videos, [Number(job.who)]).catch(report('tell'));
    },

    async ended(job) {
      const { id, film, state, why } = job;
      const cancelled = state === 'cancelled' ? sql`true` : sql`false`;
      const [videos] = await batch(db, [
        videosOf([film]),
        change(noted(job)),
        change(sql`UPDATE film_jobs SET placed = 0 WHERE id = ${id}`),
        // It never came. One that failed stays for a day, to say so.
        change(sql`DELETE FROM kept WHERE id = ${film} AND state = 'coming' AND ${cancelled}`),
        change(sql`UPDATE kept SET state = 'failed', why = ${why}, since = ${Date.now()}
          WHERE id = ${film} AND state = 'coming'`),
        forgetOnlyHere([film]),
        // One that can go on keeps what it has made so far, and the space for it.
        change(sql`UPDATE kept SET bytes = ${OWN_BYTES} WHERE id = ${film} AND NOT ${job.canGoOn ? 1 : 0}`),
      ]);
      await eraseLeft(env);
      await nudgeNext(env);
      if (job.parent) await jobOf(env, job.parent).nudge().catch(report('nudge'));
      await tellPeople(env, videos, [Number(job.who)]);
    },

    room: (film, bytes) => takeSpace(env, film, Math.ceil(bytes)),

    spend: async (_job, seconds) => (await count(db, seconds)) < HOURS.month,
    mayEncode: async () => (await usedThisMonth(db)) < HOURS.month * HOURS.share,

    async twin(film, print) {
      // Two that are both on their way find each other: whoever asked first stays.
      const [, [twin]] = await batch(db, [
        change(sql`UPDATE kept SET print = ${print} WHERE id = ${film}`),
        read<{ id: string }>(sql`SELECT t.id FROM kept t JOIN kept me ON me.id = ${film}
          WHERE t.print = ${print} AND t.id <> me.id
            AND (t.state = 'ready' OR (t.state = 'coming' AND (t.created_at, t.id) < (me.created_at, me.id)))
          ORDER BY t.state = 'ready' DESC, t.created_at, t.id LIMIT 1`),
      ]);
      return twin?.id ?? null;
    },

    async merge(film, twin) {
      const [videos, owners] = await batch(db, [
        videosOf([film]),
        ownersOf([film]),
        change(sql`UPDATE videos SET kept_id = ${twin} WHERE kept_id = ${film}`),
        change(sql`DELETE FROM kept WHERE id = ${film}`),
      ]);
      await tellOf(env, videos, owners);
    },

    async film(id, facts) {
      const [row] = await db.select().from(kept).where(eq(kept.id, id));
      if (!row) return false;
      const { asIs, version, state, ...what } = facts;
      const now = Date.now();
      const set = {
        ...what,
        ...(version ? { version: (asIs && (await ownVersion(id, facts))) || version } : {}),
        ...(state ? { state, why: null } : {}),
        ...(state && state !== row.state ? { since: now, usedAt: now } : {}),
      };
      const after = filesOf({ ...row, ...what });
      const gone = [...filesOf(row)].filter(([name]) => !after.has(name));
      await db.update(kept).set(set).where(eq(kept.id, id));
      if (gone.length)
        await db.run(sql`INSERT INTO leaving (name, bytes, at) SELECT value ->> 0, value ->> 1, ${now + REPLACED_MS}
          FROM json_each(${JSON.stringify(gone)}) WHERE true ON CONFLICT DO NOTHING`);
      if (state) {
        // Whatever was wrong with its link doesn't matter any more, once the whole film is here.
        if (state === 'ready') await db.run(sql`UPDATE videos SET fails = 0 WHERE kept_id = ${id} AND fails > 0`);
        const [videos, owner, own] = await batch(db, [videosOf([id]), ownersOf([id]), onlyHere([id])]);
        if (state === 'ready' && row.state === 'coming' && row.ownerId && own.length)
          await batch(db, [
            change(
              sql`UPDATE videos SET info = json_object('duration', ${what.seconds ?? null}) WHERE id IN ${inList(own)}`,
            ),
            change(keep(row.ownerId, own)),
          ]);
        await tellOf(env, videos, owner);
      }
      return true;
    },

    async uses(film) {
      const [row] = await db.select().from(kept).where(eq(kept.id, film));
      return row ? [...filesOf(row).keys()] : [];
    },

    unpack: () => Promise.resolve(null),

    async jobs(ids) {
      const rows = await db.all<Pick<JobNote, 'id' | 'state' | 'step'>>(
        sql`SELECT id, state, step FROM film_jobs WHERE id IN ${inList(ids)}`,
      );
      return new Map(rows.map(({ id, state, step }) => [id, { state, step }]));
    },
  };

  /**
   * A copy that is byte for byte what its link sends has the version the film had already, so what somebody saved on
   * their device before stays good, and a room that is watching it doesn't load it anew.
   */
  async function ownVersion(film: string, { file, print }: Partial<FilmFacts>): Promise<string | null> {
    const [video] = await db.all<{ kind: string; version: string | null; size: number | null }>(
      sql`SELECT kind, info ->> '$.version' AS version, info ->> '$.size' AS size FROM videos WHERE kept_id = ${film}
        ORDER BY created_at LIMIT 1`,
    );
    if (!video?.version || video.size !== file?.size) return null;
    // A link's is made of its size and first bytes, as `print` is.
    return video.kind !== 'link' || print?.startsWith(`${video.version}:`) ? video.version : null;
  }
}
