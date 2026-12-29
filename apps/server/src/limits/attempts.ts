import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import { attempts } from '../db/schema/index.ts';
import { addressKey } from './address.ts';

// Sign-in tries are counted exactly, in the database, three ways:
//   the name at this address   a few typos, then a wait that doubles
//   the address                one machine trying many names
//   the name, from anywhere    many machines trying one name
// A try is let through or told how long to wait, and waiting really ends when
// it says: tries made meanwhile neither count nor lengthen it.
export const WINDOW = 15 * 60_000;
const FIRST_WAIT = 30_000;
const FREE = { pair: 5, address: 30, name: 20 };

const keysFor = (username: string, address: string) => {
  const from = addressKey(address);
  return [
    { key: `pair:${username}|${from}`, free: FREE.pair },
    { key: `address:${from}`, free: FREE.address },
    { key: `name:${username}`, free: FREE.name },
  ] as const;
};

type Keys = ReturnType<typeof keysFor>;

/** Takes one sign-in try. 0: go ahead. Else: how long to wait, in ms. Call it before the slow hash. */
export async function takeTry(db: Db, username: string, address: string, now: number): Promise<number> {
  const keys = keysFor(username, address);
  const wait = await waitFor(db, keys, now);
  if (wait > 0) return wait;
  const [pair, from, name] = keys;
  const taken = await db.batch([count(db, pair, now), count(db, from, now), count(db, name, now)]);
  if (taken.every((rows) => rows.length === 1)) return 0;
  return Math.max(await waitFor(db, keys, now), 1000);
}

// One more try on a key. No row comes back when someone else took the last free
// one since we looked: then nothing changes either.
function count(db: Db, { key, free }: Keys[number], now: number) {
  const fresh = sql`${attempts.until} <= ${now}`;
  const over = sql`${attempts.count} + 1 - ${free}`;
  return db
    .insert(attempts)
    .values({ key, count: 1, nextAt: now, until: now + WINDOW })
    .onConflictDoUpdate({
      target: attempts.key,
      set: {
        count: sql`CASE WHEN ${fresh} THEN 1 ELSE ${attempts.count} + 1 END`,
        nextAt: sql`CASE WHEN ${fresh} OR ${over} < 0 THEN ${now}
          ELSE MIN(${attempts.until}, ${now} + ${FIRST_WAIT} * (1 << MIN(${over}, 10))) END`,
        until: sql`CASE WHEN ${fresh} THEN ${now + WINDOW} ELSE ${attempts.until} END`,
      },
      setWhere: sql`${attempts.nextAt} <= ${now} OR ${fresh}`,
    })
    .returning({ key: attempts.key });
}

async function waitFor(db: Db, keys: Keys, now: number): Promise<number> {
  const rows = await db
    .select({ nextAt: attempts.nextAt })
    .from(attempts)
    .where(
      and(
        inArray(
          attempts.key,
          keys.map((k) => k.key),
        ),
        gt(attempts.nextAt, now),
        gt(attempts.until, now),
      ),
    );
  return rows.reduce((longest, row) => Math.max(longest, row.nextAt - now), 0);
}

/** The password was right: this address starts afresh with the name, and the try doesn't count for the rest. */
export async function giveBackTry(db: Db, username: string, address: string, now: number): Promise<void> {
  const [pair, from, name] = keysFor(username, address);
  await db.batch([
    db.delete(attempts).where(eq(attempts.key, pair.key)),
    db
      .update(attempts)
      .set({ count: sql`MAX(${attempts.count} - 1, 0)`, nextAt: now })
      .where(inArray(attempts.key, [from.key, name.key])),
  ]);
}

export const sweepAttempts = (db: Db, now: number) => db.delete(attempts).where(lte(attempts.until, now));
