import type { Viewer } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import { batch, change } from '../core/batch.ts';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { inList } from '../library/rows.ts';
import { keep } from '../library/videos.ts';
import { notify } from '../users/notify.ts';
import { ids } from './tell.ts';

/**
 * Whose Library a kept film is in: by itself, or in a folder or zip they follow and didn't hide it in. For a query
 * with the row of `kept` as `c`.
 */
export const librariesOf = sql`SELECT hi.owner_id AS id FROM videos hv JOIN items hi ON hi.video_id = hv.id
    WHERE hv.kept_id = c.id
  UNION SELECT hp.owner_id FROM videos hv JOIN source_videos hs ON hs.video_id = hv.id
    JOIN playlists hp ON hp.source_id = hs.source_id
    WHERE hv.kept_id = c.id AND NOT EXISTS (SELECT 1 FROM playlist_hidden hh
      WHERE hh.playlist_id = hp.id AND hh.video_id = hv.id)`;

/**
 * One of a kept film's videos that `me` may see by themselves, or NULL. A smaller copy is in nobody's Library until it's
 * finished, and whoever had it made sees what it is. For a query with the same row.
 */
export const openTo = (me: Viewer): SQL =>
  sql`(SELECT v.id FROM videos v WHERE v.kept_id = c.id
    AND (${openVideo(me)} OR (v.kind = 'sang' AND c.owner_id = ${me.id})) ORDER BY v.created_at LIMIT 1)`;

/** The videos of these kept films that are nowhere else. They go with their copy. */
export const onlyHere = (films: readonly string[]) =>
  ids<string>(sql`SELECT id FROM videos WHERE kind = 'sang' AND ref IN ${inList(films)}`);
/** Once their copy is gone, and they're in nobody's Library any more. */
export const forgetOnlyHere = (films: readonly string[]) =>
  change(sql`DELETE FROM videos WHERE kind = 'sang' AND ref IN ${inList(films)} AND kept_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM items WHERE video_id = videos.id)
    AND NOT EXISTS (SELECT 1 FROM playlist_videos WHERE video_id = videos.id)
    AND NOT EXISTS (SELECT 1 FROM progress WHERE video_id = videos.id)`);

/**
 * Takes videos out of every Library, playlist and history, and hides them in the folders and zips people follow.
 * `mine`: all but this person's, who gets those they may see in their own.
 */
export async function takeFromAll(env: Env, videos: readonly string[], mine?: Viewer): Promise<void> {
  const which = inList(videos);
  const me = mine?.id ?? 0;
  const followed = sql`FROM source_videos sv JOIN playlists p ON p.source_id = sv.source_id
    WHERE sv.video_id IN ${which} AND p.owner_id <> ${me}`;
  const [people] = await batch(database(env), [
    ids<number>(sql`SELECT owner_id AS id FROM items WHERE video_id IN ${which}
      UNION SELECT user_id FROM progress WHERE video_id IN ${which} UNION SELECT p.owner_id ${followed}`),
    // First, because what opens it to them may be someone else's.
    ...(mine ? [change(keep(me, videos, { only: openVideo(mine) }))] : []),
    change(sql`INSERT INTO playlist_hidden (playlist_id, video_id) SELECT p.id, sv.video_id ${followed}
      ON CONFLICT DO NOTHING`),
    change(sql`DELETE FROM playlist_videos WHERE video_id IN ${which}
      AND NOT EXISTS (SELECT 1 FROM playlists p WHERE p.id = playlist_id AND p.owner_id = ${me})`),
    change(sql`DELETE FROM progress WHERE video_id IN ${which} AND user_id <> ${me}`),
    change(sql`DELETE FROM items WHERE video_id IN ${which} AND owner_id <> ${me}`),
  ]);
  await Promise.all(
    [...new Set([...people, ...(mine ? [me] : [])])].map((id) =>
      notify(env, id, { t: 'library.changed', rev: Date.now() }),
    ),
  );
}
