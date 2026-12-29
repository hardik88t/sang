import { and, eq, exists, getTableColumns, gt, isNull, notExists, SQL, sql } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { Db } from '../core/db.ts';
import { links, sessions, users } from '../db/schema/index.ts';
import { hashPassword } from './password.ts';
import { newSession } from './sessions.ts';
import { hashWord } from './words.ts';

/** What lets a new account in. `open`: anyone may, says the admin. `first`: nobody has one yet, and this one runs Sang. */
export type Entry = { by: 'invite'; word: string } | { by: 'open' } | { by: 'first' };
export type Refusal = 'name_taken' | 'invite_gone' | 'not_first';

/**
 * Makes an account and signs it in. It's one batch, which D1 runs as one transaction: the account
 * appears only if the invite was still good (or nobody was here yet), and the invite is used up
 * only if the account appeared. So two people can't share an invite, two can't both be first, and
 * nothing that fails on the way costs anyone their invite.
 */
export async function signUp(
  db: Db,
  { username, password, device }: { username: string; password: string; device: string },
  entry: Entry,
  now: number,
): Promise<{ word: string; session: string } | Refusal> {
  const passHash = await hashPassword(password);
  const invite = and(
    eq(links.tokenHash, entry.by === 'invite' ? await hashWord(entry.word) : ''),
    eq(links.kind, 'invite'),
    isNull(links.usedAt),
    gt(links.expiresAt, now),
  );
  const mayEnter = {
    invite: exists(db.select({ id: links.id }).from(links).where(invite)),
    first: notExists(db.select({ id: users.id }).from(users)),
    open: sql`1`,
  }[entry.by];
  const role = entry.by === 'first' ? 'admin' : 'user';
  // The hash has a salt nobody else has, so this finds the account only if it's the one just made.
  const made = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.username, username), eq(users.passHash, passHash)));
  const { word, row } = await newSession(0, device, now);

  const [inserted] = await db.batch([
    db
      .insert(users)
      .select(
        oneRow(db, users, { username, passHash, role, trusted: false, createdAt: now, bringing: 'none' }, mayEnter),
      )
      .onConflictDoNothing({ target: users.username })
      .returning({ id: users.id }),
    db
      .update(links)
      .set({ usedAt: now, usedBy: sql`${made}` })
      .where(and(invite, exists(made))),
    db.insert(sessions).select(oneRow(db, sessions, { ...row, userId: sql`${made}` }, exists(made))),
  ]);
  if (inserted.length === 1) return { word, session: row.id };
  if (entry.by === 'first') return 'not_first';
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
  return taken ? 'name_taken' : 'invite_gone';
}

/** These values as a row to insert, or no row when the condition doesn't hold. A column left out is NULL. */
function oneRow<T extends SQLiteTable>(
  db: Db,
  table: T,
  values: { [K in keyof T['$inferInsert']]: T['$inferInsert'][K] | SQL },
  when: SQL,
) {
  const given: Record<string, unknown> = values;
  const fields = Object.entries(getTableColumns(table)).map(([name, column]) => {
    const value = given[name] ?? null;
    return [name, (value instanceof SQL ? value : sql`${sql.param(value, column)}`).as(column.name)];
  });
  return db
    .select(Object.fromEntries(fields) as { [K in keyof T['$inferInsert']]: SQL.Aliased })
    .from(sql`(SELECT 1)`)
    .where(when);
}

export const nobodyYet = async (db: Db): Promise<boolean> =>
  (await db.select({ id: users.id }).from(users).limit(1)).length === 0;
