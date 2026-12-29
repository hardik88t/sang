import type { Role } from '@sang/protocol';
import { and, asc, count, eq, exists, gt, max, ne, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { hashPassword } from '../auth/password.ts';
import type { Db } from '../core/db.ts';
import { links, sessions, users } from '../db/schema/index.ts';

const PAGE = 50;
export interface Who {
  id: number;
  username: string;
}

/** People by name, a page at a time. `after` is the last name of the page before. */
export async function listPeople(
  db: Db,
  { q = '', after = '' }: { q?: string | undefined; after?: string | undefined },
) {
  // instr, not LIKE: what is typed is looked for as it is, so % and _ mean themselves.
  const named = q ? sql`instr(${users.username}, ${q.trim().toLowerCase()}) > 0` : undefined;
  const [rows, [all]] = await db.batch([
    db
      .select({
        id: users.id,
        username: users.username,
        role: users.role,
        trusted: users.trusted,
        createdAt: users.createdAt,
        seenAt: max(sessions.seenAt),
        devices: count(sessions.id),
      })
      .from(users)
      .leftJoin(sessions, and(eq(sessions.userId, users.id), gt(sessions.expiresAt, Date.now())))
      .where(and(gt(users.username, after), named))
      .groupBy(users.id)
      .orderBy(asc(users.username))
      .limit(PAGE + 1),
    db.select({ n: count() }).from(users).where(named),
  ]);
  const people = rows.slice(0, PAGE);
  return { people, next: rows.length > PAGE ? (people.at(-1)?.username ?? null) : null, total: all?.n ?? 0 };
}

export async function findPerson(db: Db, id: number): Promise<(Who & { role: Role }) | null> {
  const [who] = await db
    .select({ id: users.id, username: users.username, role: users.role })
    .from(users)
    .where(eq(users.id, id));
  return who ?? null;
}

/** An account made by the admin, with a password they pass on. Null: the name is taken. */
export async function addPerson(db: Db, username: string, password: string): Promise<{ id: number } | null> {
  const [made] = await db
    .insert(users)
    .values({ username, passHash: await hashPassword(password), createdAt: Date.now() })
    .onConflictDoNothing({ target: users.username })
    .returning({ id: users.id });
  return made ?? null;
}

export const setTrusted = (db: Db, id: number, trusted: boolean) =>
  db.update(users).set({ trusted }).where(eq(users.id, id));

/**
 * Makes someone an admin, or an ordinary person again. Nobody changes their own, and only an admin
 * can: two who demote each other at once can't both succeed, so there is always one left.
 */
export async function setRole(db: Db, id: number, role: Role, by: number): Promise<boolean> {
  if (id === by) return false;
  const [changed] = await db.batch([
    db
      .update(users)
      .set({ role })
      .where(and(eq(users.id, id), exists(anAdmin(db, eq(asker.id, by)))))
      .returning({ id: users.id }),
    // A link that signs in to an admin's account must not exist.
    db.delete(links).where(and(eq(links.userId, id), eq(links.kind, 'signin'))),
  ]);
  return changed.length === 1;
}

/** Ends every session and unused sign-in link. What they have open is the caller's to close, after this. */
export const signOutEverywhere = (db: Db, id: number) =>
  db.batch([
    db.delete(sessions).where(eq(sessions.userId, id)),
    db.delete(links).where(and(eq(links.userId, id), eq(links.kind, 'signin'))),
  ]);

/** Deletes the row, and with it all that is tied to it. Never the last admin's. */
export async function removeRow(db: Db, id: number): Promise<boolean> {
  const gone = await db
    .delete(users)
    .where(and(eq(users.id, id), or(ne(users.role, 'admin'), exists(anAdmin(db, ne(asker.id, id))))))
    .returning({ id: users.id });
  return gone.length === 1;
}

export const isLastAdmin = async (db: Db, id: number): Promise<boolean> =>
  (await findPerson(db, id))?.role === 'admin' && (await anAdmin(db, ne(asker.id, id)).limit(1)).length === 0;

const asker = alias(users, 'asker');
const anAdmin = (db: Db, which: SQL) =>
  db
    .select({ id: asker.id })
    .from(asker)
    .where(and(eq(asker.role, 'admin'), which));
