import { sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { forLog } from '../core/errors.ts';

/** The object that does a job. */
export const jobOf = (env: Env, id: string) => env.JOBS.get(env.JOBS.idFromName(id));

/** Calls off what is being done to a film. False when that was nothing. */
export async function stopJobs(env: Env, db: Db, film: string, kind: 'copy' | 'shrink'): Promise<boolean> {
  const jobs = await db.all<{ id: string }>(
    sql`SELECT id FROM film_jobs WHERE film = ${film} AND kind = ${kind} AND ended_at IS NULL`,
  );
  for (const job of jobs) await jobOf(env, job.id).cancel();
  return jobs.length > 0;
}

/** For work nobody waits for: what went wrong, for the log. */
export const report = (where: string) => (error: unknown) =>
  console.error(JSON.stringify({ where: `kept: ${where}`, error: forLog(error) }));
