import type { Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { Refused } from '../core/errors.ts';
import { filmFor, lookAgain, type OpenFilm } from '../films/open.ts';
import { keysIn } from '../library/lists.ts';
import { findPlaylist } from '../library/playlists.ts';
import { inList } from '../library/rows.ts';
import { keepFilm } from './keep.ts';

/** Google says at once what's wrong, how big it is and which version. A link isn't asked: some open only once. */
export const lookFirst = async (env: Env, db: Db, film: OpenFilm, request: Request): Promise<OpenFilm> =>
  film.kind === 'drive' ? lookAgain(env, db, film, request) : film;

/** After these the next film would hear the same. */
const OVER = new Set<string>(['full', 'off']);

/** Starts keeping what a playlist shows, one after the other: the first episode comes first. */
export async function keepAll(env: Env, db: Db, viewer: Viewer, playlist: string, request: Request) {
  await findPlaylist(db, viewer, playlist);
  const keys = await keysIn(db, viewer, playlist);
  const here = await db.all<{ key: string }>(sql`SELECT v.id AS key FROM videos v JOIN kept c ON c.id = v.kept_id
    WHERE v.id IN ${inList(keys)} AND c.state IN ('ready', 'coming')`);
  const has = new Set(here.map(({ key }) => key));
  let why: string | null = null;
  for (const key of keys) {
    if (has.has(key)) continue;
    try {
      const film = await lookFirst(env, db, await filmFor(env, db, viewer, key), request);
      await keepFilm(env, db, viewer, film, new URL(request.url).origin);
      has.add(key);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      why ??= error.message;
      if (OVER.has(error.code)) break;
    }
  }
  return { kept: has.size, left: keys.length - has.size, why };
}
