import { eq } from 'drizzle-orm';
import { closeSockets } from '../auth/sockets.ts';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { rooms } from '../db/schema/index.ts';
import { cleanUp } from '../library/bring.ts';
import { isLastAdmin, removeRow, signOutEverywhere, type Who } from './people.ts';

/**
 * Deletes an account and all that is its own. Its sessions go first, so nothing new appears while
 * the rest is cleared; the row goes last and takes what is tied to it along. If a step fails the
 * account is still there, and it can be done again.
 */
export async function removeAccount(env: Env, who: Who): Promise<'removed' | 'last_admin'> {
  const db = database(env);
  if (await isLastAdmin(db, who.id)) return 'last_admin';
  await signOutEverywhere(db, who.id);
  await closeSockets(env, who);
  const theirs = await db.delete(rooms).where(eq(rooms.ownerId, who.id)).returning({ id: rooms.id });
  await Promise.all(theirs.map(({ id }) => env.ROOMS.get(env.ROOMS.idFromName(id)).close()));
  if (!(await removeRow(db, who.id))) return 'last_admin';
  await cleanUp(env);
  return 'removed';
}
