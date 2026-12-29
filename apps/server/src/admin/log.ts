import type { Deed } from '@sang/protocol';
import { desc, lt } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import { adminLog } from '../db/schema/index.ts';

const KEPT = 90 * 24 * 60 * 60_000;
const PAGE = 50;

/** Never write in `detail` what an admin mustn't see: no names of private rooms or films. */
export async function noteDeed(
  db: Db,
  by: string,
  what: Deed,
  whom: string | null = null,
  detail: string | null = null,
) {
  const now = Date.now();
  await db.batch([
    db.insert(adminLog).values({ at: now, by, what, whom, detail }),
    db.delete(adminLog).where(lt(adminLog.at, now - KEPT)),
  ]);
}

/** Newest first; `before` is the last id of the page before. */
export async function readLog(db: Db, before?: number) {
  const rows = await db
    .select()
    .from(adminLog)
    .where(before === undefined ? undefined : lt(adminLog.id, before))
    .orderBy(desc(adminLog.id))
    .limit(PAGE + 1);
  return { entries: rows.slice(0, PAGE), next: rows.length > PAGE ? (rows[PAGE - 1]?.id ?? null) : null };
}
