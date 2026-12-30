import { sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';

const HOUR = 3600;

/**
 * How many seconds of processor time the converter has in a month. It costs money ($0.07 an hour after the 6 or so that
 * are in the plan: $3 at most), so more than this is for the owner to say, not for code. A fifth is for films that need
 * only minutes, and to finish those that were begun: making pictures again stops before.
 */
export const HOURS = { month: 40 * HOUR, share: 0.8 };

/** By the world's clock, as Cloudflare counts it. */
const thisMonth = () => new Date().toISOString().slice(0, 7);

/** Seconds of this month, for a query. */
export const converted = () =>
  sql<number>`COALESCE((SELECT seconds FROM converter_time WHERE month = ${thisMonth()}), 0)`;

export async function usedThisMonth(db: Db): Promise<number> {
  const [row] = await db.all<{ seconds: number }>(sql`SELECT ${converted()} AS seconds`);
  return row?.seconds ?? 0;
}

/** Counts more of it. Gives back all there was this month. */
export async function count(db: Db, seconds: number): Promise<number> {
  if (!(seconds > 0)) return usedThisMonth(db);
  const [row] = await db.all<{ seconds: number }>(sql`
    INSERT INTO converter_time (month, seconds) VALUES (${thisMonth()}, ${seconds})
    ON CONFLICT (month) DO UPDATE SET seconds = converter_time.seconds + excluded.seconds RETURNING seconds`);
  return row?.seconds ?? 0;
}
