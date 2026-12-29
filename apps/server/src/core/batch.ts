import type { SQL } from 'drizzle-orm';
import { SQLiteAsyncDialect } from 'drizzle-orm/sqlite-core';
import type { Db } from './db.ts';

/** One statement of a batch, and what's read from its result. */
export interface Statement<T> {
  sql: SQL;
  result(from: D1Result): T;
}
export const read = <T>(sql: SQL): Statement<T[]> => ({ sql, result: ({ results }) => results as T[] });
/** For a change: how many rows it touched, with those that went along in other tables. */
export const change = (sql: SQL): Statement<number> => ({ sql, result: ({ meta }) => meta.changes });

type Results<S extends readonly Statement<unknown>[]> = {
  -readonly [I in keyof S]: S[I] extends Statement<infer T> ? T : never;
};
const dialect = new SQLiteAsyncDialect();

/**
 * Statements written as SQL, in one trip and one transaction: all of them happen, or none.
 * Drizzle's own `db.batch` takes only what its query builder made.
 */
export async function batch<const S extends readonly Statement<unknown>[]>(db: Db, statements: S): Promise<Results<S>> {
  const client = (db as Db & { $client: D1Database }).$client;
  const results = await client.batch(
    statements.map(({ sql }) => {
      const query = dialect.sqlToQuery(sql);
      return client.prepare(query.sql).bind(...query.params);
    }),
  );
  return results.map((result, i) => statements[i]?.result(result)) as Results<S>;
}
