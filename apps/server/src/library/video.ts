import { pageOf } from '@sang/library';
import type { Followed, RouteChecked, routes, Site, VideoDetails, Viewer, Visibility } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { openPlaylist, playlistsAs } from '../access/playlists.ts';
import { listedItem, notHidden } from '../access/videos.ts';
import { batch, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import { gone, refuse } from '../core/errors.ts';
import { videosByKey } from './lists.ts';
import { inList } from './rows.ts';
import { rename } from './videos.ts';

const IN_PLAYLIST = 'It’s in a playlist, so whoever sees the playlist sees it. Change the playlist instead';

/** One video, with what its own page shows. */
export async function videoDetails(db: Db, me: Viewer, key: string): Promise<VideoDetails> {
  const [card] = await videosByKey(db, me, [key]);
  if (!card) return gone('video');
  const [about, lists, items] = await batch(db, [
    read<{ kind: Site; ref: string }>(sql`SELECT kind, ref FROM videos WHERE id = ${key}`),
    read<{ id: string; name: string; mine: number; follows: Followed | null }>(sql`
      SELECT p.id, p.name, p.owner_id = ${me.id} AS mine, s.kind AS follows
      FROM playlists p LEFT JOIN sources s ON s.id = p.source_id WHERE (p.id IN (SELECT playlist_id FROM playlist_videos WHERE video_id = ${key})
        OR p.source_id IN (SELECT source_id FROM source_videos WHERE video_id = ${key})) AND ${openPlaylist(me)}
        AND ${notHidden(me, playlistsAs('p'), { id: sql`${key}` })}
      ORDER BY mine DESC, p.name LIMIT 50`),
    read<{ share: string; by: string; level: Visibility; mine: number }>(sql`SELECT i.share_key AS share,
        u.username AS "by", i.visibility AS level, i.owner_id = ${me.id} AS mine FROM items i JOIN users u ON u.id = i.owner_id
      WHERE i.video_id = ${key} AND ${listedItem(me)} ORDER BY mine DESC LIMIT 1`),
  ]);
  const [video] = about;
  const [item] = items;
  const inList_ = await ownListWith(db, me.id, key);
  return {
    ...card,
    by: item && !item.mine ? item.by : null,
    visibility: item && !item.mine ? item.level : card.visibility,
    page: video ? pageOf(video.kind, video.ref) : null,
    share: item && !inList_ ? item.share : null,
    playlists: lists.map(({ mine, ...list }) => ({ ...list, mine: Boolean(mine) })),
    levelFrom: inList_,
  };
}

/** The name of a playlist of theirs that holds it, which then decides who sees it. */
async function ownListWith(db: Db, userId: number, key: string): Promise<string | null> {
  const [list] = await db.all<{ name: string }>(sql`SELECT p.name FROM playlist_videos pv
    JOIN playlists p ON p.id = pv.playlist_id WHERE pv.video_id = ${key} AND p.owner_id = ${userId}
    ORDER BY p.visibility = 'public' DESC, p.visibility = 'unlisted' DESC LIMIT 1`);
  return list?.name ?? null;
}

/** Their own name for it, and who sees it. */
export async function changeVideo(db: Db, me: Viewer, input: RouteChecked<typeof routes.library.change>) {
  const { key, title, visibility } = input;
  const [card] = await videosByKey(db, me, [key]);
  if (!card) return gone('video');
  if (visibility !== undefined) {
    if (!card.mine) refuse('not_allowed', 'Only whoever added it chooses who sees it');
    const { meta } = await db.run(sql`UPDATE items SET visibility = ${visibility}
      WHERE owner_id = ${me.id} AND video_id = ${key} AND NOT EXISTS (SELECT 1 FROM playlist_videos pv
        JOIN playlists p ON p.id = pv.playlist_id WHERE pv.video_id = items.video_id AND p.owner_id = ${me.id})`);
    if (!meta.changes) refuse('bad_input', IN_PLAYLIST);
  }
  if (title !== undefined) await db.run(rename(me.id, key, title));
}

export interface Opened {
  kind: 'playlist' | 'video';
  id: string;
  name: string;
}
/** What a shared link opens. From then on it's on this person's pages, for as long as its owner shares it. */
export async function openShared(db: Db, me: Viewer, share: string): Promise<Opened> {
  const [found] = await db.all<Opened & { ownerId: number; row: string }>(sql`
    SELECT 'playlist' AS kind, p.id, p.name, p.owner_id AS ownerId, p.id AS "row" FROM playlists p
      WHERE p.share_key = ${share} AND (p.visibility <> 'private' OR p.owner_id = ${me.id})
    UNION ALL
    SELECT 'video', i.video_id, COALESCE(i.title, v.title), i.owner_id, i.id FROM items i JOIN videos v ON v.id = i.video_id
      WHERE i.share_key = ${share} AND (i.visibility <> 'private' OR i.owner_id = ${me.id})`);
  if (!found) return refuse('gone', 'That link doesn’t open anything any more. Its owner may have made it private');
  const { kind, id, name, ownerId, row } = found;
  if (ownerId !== me.id) {
    const now = Date.now();
    await db.run(
      kind === 'playlist'
        ? sql`INSERT INTO playlist_openers (user_id, playlist_id, opened_at) VALUES (${me.id}, ${row}, ${now})
            ON CONFLICT DO UPDATE SET opened_at = excluded.opened_at`
        : sql`INSERT INTO item_openers (user_id, item_id, opened_at) VALUES (${me.id}, ${row}, ${now})
            ON CONFLICT DO UPDATE SET opened_at = excluded.opened_at`,
    );
  }
  return { kind, id, name };
}

export const forgetShared = (db: Db, me: Viewer, kind: string, id: string) =>
  kind === 'playlist'
    ? db.run(sql`DELETE FROM playlist_openers WHERE user_id = ${me.id} AND playlist_id = ${id}`)
    : db.run(sql`DELETE FROM item_openers WHERE user_id = ${me.id}
        AND item_id IN (SELECT id FROM items WHERE video_id IN ${inList([id])})`);
