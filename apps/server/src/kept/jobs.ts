import type { Env } from '../core/env.ts';
import { forLog } from '../core/errors.ts';

/** The object that does a job. */
export const jobOf = (env: Env, id: string) => env.JOBS.get(env.JOBS.idFromName(id));

/** For work nobody waits for: what went wrong, for the log. */
export const report = (where: string) => (error: unknown) =>
  console.error(JSON.stringify({ where: `kept: ${where}`, error: forLog(error) }));
