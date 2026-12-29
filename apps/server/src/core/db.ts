import { type DrizzleD1Database, drizzle } from 'drizzle-orm/d1';
import * as schema from '../db/schema/index.ts';
import type { Env } from './env.ts';

export type Db = DrizzleD1Database<typeof schema>;
export const database = (env: Pick<Env, 'DB'>): Db => drizzle(env.DB, { schema });
