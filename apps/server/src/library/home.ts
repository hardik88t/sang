import type { RouteOutput, routes, Viewer } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { openVideo } from '../access/videos.ts';
import { batch, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import { going, history, inNoPlaylist, inPlaylists, mine, rowsOf, shared } from './lists.ts';
import { selectPlaylists } from './playlists.ts';
import { type PlaylistRow, toPlaylist, toVideo, type VideoRow } from './rows.ts';

const FILMS = 12;
const PLAYLISTS = 6;
/** Which playlists were used lately shows in the last this many videos watched. */
const LATELY = 50;

/** Home's part of the Library, in two trips to the database. */
export async function forHome(db: Db, me: Viewer): Promise<RouteOutput<typeof routes.library.home>> {
  const lately = sql`(SELECT video_id, played_at FROM progress WHERE user_id = ${me.id} AND played_at IS NOT NULL
    ORDER BY played_at DESC LIMIT ${LATELY})`;
  const used = sql`COALESCE((SELECT MAX(k.played_at) FROM ${lately} k WHERE k.video_id IN (
      SELECT video_id FROM playlist_videos WHERE playlist_id = p.id
      UNION ALL SELECT video_id FROM source_videos WHERE source_id = p.source_id)), p.created_at)`;
  const newest = sql`ORDER BY x.since DESC, v.id DESC LIMIT ${FILMS}`;
  const unseen = sql`NOT COALESCE(g.watched, 0)`;
  const [middle, loose, others, lists] = await batch(db, [
    read<VideoRow>(rowsOf(me, history(me), { where: sql`${going} AND ${openVideo(me)}`, end: newest })),
    read<VideoRow>(
      rowsOf(me, mine(me), {
        where: sql`${inNoPlaylist(me)} AND ${unseen} AND NOT COALESCE(g.position, 0)`,
        end: newest,
      }),
    ),
    read<VideoRow>(rowsOf(me, shared(me), { where: sql`true`, end: newest })),
    read<PlaylistRow>(selectPlaylists(me, sql`p.owner_id = ${me.id} ORDER BY ${used} DESC LIMIT ${PLAYLISTS}`)),
  ]);
  const inside = lists.length
    ? await batch(
        db,
        lists.map((list) =>
          read<VideoRow>(
            rowsOf(me, inPlaylists(me, sql`p.id = ${list.id}`), {
              where: sql`NOT x.hidden AND ${unseen}`,
              end: sql`ORDER BY x.place, v.id LIMIT ${FILMS}`,
            }),
          ),
        ),
      )
    : [];
  return {
    going: middle.map(toVideo),
    playlists: lists.flatMap((row, i) => {
      const videos = inside[i] ?? [];
      return videos.length ? [{ list: toPlaylist(me, row), videos: videos.map(toVideo) }] : [];
    }),
    loose: loose.map(toVideo),
    shared: others.map(toVideo),
  };
}
