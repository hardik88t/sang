import { type KeyState, tryKey } from '@sang/library';
import type { Sources } from '@sang/protocol';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { settings } from '../db/schema/index.ts';
import { googleOf } from '../library/sites.ts';

/** However many admins look, and however often, Google isn't asked more than this. */
const EVERY_MS = 3 * 60_000;
const KEY = 'google';

/** What is written down of it: never the key, or anything made from it. */
interface Tried {
  askedAt: number;
  said?: { at: number; drive: KeyState; youtube: KeyState };
}

/** Where videos may come from, and whether Google still takes the key: seen here before friends complain. */
export async function readSources(
  env: Env,
  db: Db,
  request: Request,
  later: (work: Promise<unknown>) => void,
): Promise<Sources> {
  const storage = Boolean(env.FILMS);
  const google = googleOf(env, request);
  const { key } = google;
  if (!key) return { drive: 'none', youtube: 'none', triedAt: null, storage };
  const mayAsk = await takeTurn(db, Date.now());
  const asking = mayAsk ? ask(db, { ...google, key }) : lastSaid(db);
  // An admin who leaves the page has still used up the turn, so the answer is written down for the next one.
  if (mayAsk) later(asking);
  const said = await asking;
  if (!said) return { drive: 'trying', youtube: 'trying', triedAt: null, storage };
  return { drive: said.drive, youtube: said.youtube, triedAt: said.at, storage };
}

/** Whether it's this call that asks. Of two at once, the database lets one through. */
async function takeTurn(db: Db, now: number): Promise<boolean> {
  const turns = await db
    .insert(settings)
    .values({ key: KEY, value: { askedAt: now } satisfies Tried })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: sql`json_set(${settings.value}, '$.askedAt', ${now})` },
      setWhere: sql`${settings.value} ->> '$.askedAt' <= ${now - EVERY_MS}`,
    })
    .returning({ key: settings.key });
  return turns.length > 0;
}

async function ask(db: Db, google: Parameters<typeof tryKey>[0]): Promise<Tried['said']> {
  const said = { at: Date.now(), ...(await tryKey(google)) };
  await db
    .update(settings)
    .set({ value: sql`json_set(${settings.value}, '$.said', json(${JSON.stringify(said)}))` })
    .where(eq(settings.key, KEY));
  return said;
}

async function lastSaid(db: Db): Promise<Tried['said']> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY));
  return (row?.value as Tried | undefined)?.said;
}
