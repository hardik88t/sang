import type { SiteSettings } from '@sang/protocol';
import { SITE_RULES } from '@sang/room';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import { settings } from '../db/schema/index.ts';

const KEY = 'site';
const START: SiteSettings = { ...SITE_RULES, signUps: false };

/** The site's switches. One that was never changed is as `START` says. */
export async function readSettings(db: Db): Promise<SiteSettings> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY));
  return { ...START, ...(row?.value as Partial<SiteSettings> | undefined) };
}

/** Changes only what is given, so two admins who change different switches at once both get theirs. */
export async function changeSettings(db: Db, change: Partial<SiteSettings>): Promise<SiteSettings> {
  await db
    .insert(settings)
    .values({ key: KEY, value: change })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: sql`json_patch(${settings.value}, ${JSON.stringify(change)})` },
    });
  return readSettings(db);
}
