import type { JobNote } from '@sang/film-jobs';
import { sql } from 'drizzle-orm';
import { type Db, database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { jobOf, report } from './jobs.ts';

/** At once: copies for one person, copies in all, and films being made smaller. The rest wait in line. */
const PLACES = { each: 2, copies: 6, encodes: 3 };
/** When a place is free, this many who wait hear of it. Anyone else asks by themselves each minute. */
const NUDGED = 10;

const countOf = (kind: string, more = sql`true`) =>
  sql`(SELECT count(*) FROM film_jobs p WHERE p.placed AND p.ended_at IS NULL AND p.kind = ${kind} AND ${more})`;

/** Takes one of the places, unless they're all taken. Counted where it's taken, so there's never one too many. */
export async function takePlace(db: Db, { id, who }: Pick<JobNote, 'id' | 'who'>): Promise<boolean> {
  const userId = Number(who);
  const { meta } = await db.run(sql`UPDATE film_jobs SET placed = 1 WHERE id = ${id} AND (placed OR kind = 'zip'
    OR (kind = 'shrink' AND ${countOf('shrink')} < ${PLACES.encodes})
    OR (kind = 'copy' AND ${countOf('copy')} < ${PLACES.copies}
      AND (EXISTS (SELECT 1 FROM users WHERE id = ${userId} AND role = 'admin')
        OR ${countOf('copy', sql`p.user_id = ${userId}`)} < ${PLACES.each})))`);
  return meta.changes > 0;
}

/** A place is free: those who wait longest try again. */
export async function nudgeNext(env: Env): Promise<void> {
  const waiting = await database(env).all<{ id: string }>(sql`SELECT id FROM film_jobs
    WHERE ended_at IS NULL AND state = 'queued' ORDER BY created_at LIMIT ${NUDGED}`);
  await Promise.all(waiting.map(({ id }) => jobOf(env, id).nudge().catch(report('nudge'))));
}
