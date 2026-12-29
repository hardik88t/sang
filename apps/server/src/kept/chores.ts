import type { JobNote } from '@sang/film-jobs';
import { sql } from 'drizzle-orm';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { dropSilent } from '../library/sounds.ts';
import { bookOf } from './book.ts';
import { clear } from './clean.ts';
import { jobOf, report } from './jobs.ts';
import { eraseLeft, makeWay } from './space.ts';

const SILENT_MS = 10 * 60_000;
const FORGET_MS = 24 * 3600_000;
/** The hour, by the world's clock, when most people here sleep. */
const NIGHT = 22;

/** Every ten minutes: what mustn't depend on anybody having Sang open. */
export async function doChores(env: Env, at: number): Promise<void> {
  const time = new Date(at);
  const isHour = time.getUTCMinutes() < 10;
  if (isHour && time.getUTCHours() === NIGHT) await forget(env, at);
  if (!env.FILMS) return;
  await dropSilent(database(env), at);
  await eraseLeft(env);
  await askSilentJobs(env, at);
  // Once an hour, what is past its time goes, and from half full on the oldest. At night whatever else may go too.
  if (!isHour) return;
  if (time.getUTCHours() === NIGHT) await clear(env);
  await makeWay(env);
}

/** What someone took out of their history is kept for a day, so that a page that was still open can't put it back. */
const forget = (env: Env, at: number) =>
  database(env).run(sql`DELETE FROM progress WHERE forgotten AND updated_at < ${at - FORGET_MS}`);

/** A job that hasn't said anything for a while is asked. One that knows of nothing never got to start. */
async function askSilentJobs(env: Env, at: number): Promise<void> {
  const db = database(env);
  const silent = await db.all<{ id: string; film: string; who: number | null; createdAt: number }>(sql`
    SELECT id, film, user_id AS who, created_at AS createdAt FROM film_jobs
    WHERE ended_at IS NULL AND updated_at < ${at - SILENT_MS} LIMIT 50`);
  const book = bookOf(env);
  await Promise.all(
    silent.map(async ({ id, film, who, createdAt }) => {
      const job = jobOf(env, id);
      const note = await job.note();
      if (note && note.endedAt === null) {
        await book.note(note);
        await job.nudge();
        return;
      }
      const lost: JobNote = {
        id,
        film,
        who: String(who ?? 0),
        parent: null,
        kind: 'copy',
        state: 'failed',
        step: 'open',
        pct: 0,
        why: 'storage_trouble',
        detail: 'It was lost',
        wakeAt: null,
        createdAt,
        startedAt: null,
        endedAt: at,
        canGoOn: false,
      };
      await book.ended(note ?? lost);
    }),
  ).catch(report('silent jobs'));
}
