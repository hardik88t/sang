import type { Google } from '@sang/library';
import type { Stayed } from '@sang/protocol';
import { eq } from 'drizzle-orm';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { users } from '../db/schema/index.ts';
import { putThings } from '../library/bring.ts';
import type { LiveSession } from './live.ts';

/**
 * Brings someone's things over, once they are in. Doing it again adds only what is missing. How it went and what
 * stayed behind stand on their account, so a page can say so and offer to try again. False: they didn't come.
 */
export async function bringThings(env: Env, userId: number, there: LiveSession, google: Google): Promise<boolean> {
  const say = (bringing: 'done' | 'failed', stayed: Stayed | null = null) =>
    database(env).update(users).set({ bringing, stayed }).where(eq(users.id, userId));
  try {
    const { zips, films, ...things } = await there.read();
    const { failed } = await putThings(env, userId, things, google);
    await say('done', zips.length || films || failed ? { zips, films, failed } : null);
    return true;
  } catch (error) {
    // Its name only: the words of a database error hold the values it was given.
    console.error(JSON.stringify({ where: 'bring', error: error instanceof Error ? error.name : 'unknown' }));
    await say('failed');
    return false;
  } finally {
    await there.end();
  }
}
