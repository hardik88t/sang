import { randomId } from '@sang/kit';
import type { VideoKind } from '@sang/library';
import { MOST_IN_PLAYLIST, type Viewer, type Visibility } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { listedItem, openVideo } from '../access/videos.ts';
import { batch, change, read } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import { each, inList } from './rows.ts';
import type { FoundVideo } from './sites.ts';

const MOST_VIDEOS = 2000;
const STEP = 1024;

/**
 * Keeps what a site said about its videos. One row for each video in all of Sang, so the second person to add
 * it finds it there; a row that says the same already isn't written.
 */
export const saveVideos = (found: readonly FoundVideo[], now: number): SQL =>
  sql`INSERT INTO videos (id, kind, ref, title, info, created_at)
    SELECT value ->> 'id', value ->> 'kind', value ->> 'ref', value ->> 'title', value -> 'info', ${now}
    FROM ${each(found.map((video) => ({ id: randomId(16), ...video })))} WHERE true
    ON CONFLICT (kind, ref) DO UPDATE SET title = excluded.title, info = json_patch(info, excluded.info), fails = 0
    WHERE title <> excluded.title OR info <> json_patch(info, excluded.info) OR fails > 0`;

/** The keys of videos that were just saved, in the order given. */
export async function saveAndName(db: Db, found: readonly FoundVideo[]): Promise<string[]> {
  if (!found.length) return [];
  const refs = found.map(({ kind, ref }) => ({ kind, ref }));
  const [, rows] = await batch(db, [
    change(saveVideos(found, Date.now())),
    read<{ id: string }>(sql`SELECT v.id FROM ${each(refs)} k
      JOIN videos v ON v.kind = k.value ->> 'kind' AND v.ref = k.value ->> 'ref' ORDER BY k.key`),
  ]);
  return rows.map((row) => row.id);
}

/**
 * Puts videos in someone's Library, as long as there is room. What they have already stays as it is. Having a
 * video is what opens it, so `only` leaves out any they haven't been shown to be allowed.
 */
export function keep(
  ownerId: number,
  keys: readonly string[],
  { title, visibility = 'private', only = sql`true` }: { title?: string; visibility?: Visibility; only?: SQL } = {},
) {
  const now = Date.now();
  const rows = keys.map((video, i) => ({ video, id: randomId(16), share: randomId(20), at: now - i }));
  const again = title === undefined ? sql`NOTHING` : sql`UPDATE SET title = excluded.title`;
  return sql`INSERT INTO items (id, owner_id, video_id, title, visibility, share_key, added_at)
    SELECT k.value ->> 'id', ${ownerId}, v.id, ${title ?? null}, ${visibility}, k.value ->> 'share', k.value ->> 'at'
    FROM ${each(rows)} k JOIN videos v ON v.id = k.value ->> 'video'
    WHERE (SELECT count(*) FROM items WHERE owner_id = ${ownerId}) + k.key < ${MOST_VIDEOS} AND ${only}
    ON CONFLICT (owner_id, video_id) DO ${again}`;
}

/**
 * Whether a film someone sees in a room goes in their Library. A link that isn't shared with them, and a copy that only
 * Sang has, stay whose they are.
 */
export const isForThem = ({ open, kind }: { open: number; kind: VideoKind }): boolean =>
  Boolean(open) || kind === 'drive' || kind === 'youtube';

/** The same for a film someone plays: only if it isn't in their Library, or in something they follow. */
export const keepPlayed = (userId: number, key: string) =>
  sql`INSERT INTO items (id, owner_id, video_id, visibility, share_key, added_at)
    SELECT ${randomId(16)}, ${userId}, v.id, 'private', ${randomId(20)}, ${Date.now()} FROM videos v
    WHERE v.id = ${key} AND v.kind <> 'zip'
      AND (SELECT count(*) FROM items WHERE owner_id = ${userId}) < ${MOST_VIDEOS}
      AND NOT EXISTS (SELECT 1 FROM source_videos sv JOIN playlists p ON p.source_id = sv.source_id
        WHERE sv.video_id = v.id AND p.owner_id = ${userId})
    ON CONFLICT (owner_id, video_id) DO NOTHING`;

/** At the end of a playlist, in order, as many as fit. Only videos `me` may see. */
const putLast = (me: Viewer, playlistId: string, keys: readonly string[]) =>
  sql`INSERT INTO playlist_videos (playlist_id, video_id, position, added_at)
    SELECT ${playlistId}, v.id, (SELECT COALESCE(MAX(position), 0) FROM playlist_videos WHERE playlist_id = ${playlistId})
      + ${STEP} * ROW_NUMBER() OVER (ORDER BY k.key), ${Date.now()}
    FROM ${each(keys)} k JOIN videos v ON v.id = k.value
    WHERE ${openVideo(me)}
      AND NOT EXISTS (SELECT 1 FROM playlist_videos o WHERE o.playlist_id = ${playlistId} AND o.video_id = v.id)
    ORDER BY k.key
    LIMIT (SELECT MAX(0, ${MOST_IN_PLAYLIST} - count(*)) FROM playlist_videos WHERE playlist_id = ${playlistId})`;

export interface Put {
  added: number;
  already: number;
  left: number;
}

/**
 * Adds videos to someone's own playlist and to their Library. From then on the playlist decides who sees them,
 * so a level they had by themselves goes, and whoever opened their link needs the playlist.
 */
export async function putIn(
  db: Db,
  me: Viewer,
  playlist: { id: string; ownerId: number },
  asked: readonly string[],
): Promise<Put> {
  const keys = [...new Set(asked)];
  if (!keys.length) return { added: 0, already: 0, left: 0 };
  const inIt = sql`SELECT video_id FROM playlist_videos WHERE playlist_id = ${playlist.id} AND video_id IN ${inList(keys)}`;
  const theirs = sql`owner_id = ${playlist.ownerId} AND video_id IN (${inIt})`;
  const howMany = sql`SELECT count(*) AS n FROM (${inIt})`;
  const mayAdd = sql`SELECT count(*) AS n FROM videos v WHERE v.id IN ${inList(keys)} AND ${openVideo(me)}`;
  const [before, open, , after] = await batch(db, [
    read<{ n: number }>(howMany),
    read<{ n: number }>(mayAdd),
    change(putLast(me, playlist.id, keys)),
    read<{ n: number }>(howMany),
    change(sql`DELETE FROM item_openers WHERE item_id IN (SELECT id FROM items WHERE ${theirs})`),
    change(sql`UPDATE items SET visibility = 'private' WHERE visibility <> 'private' AND ${theirs}`),
    // It's in its owner's Library too, and stays there when it's taken out of the playlist.
    change(keep(playlist.ownerId, keys, { only: sql`v.id IN (${inIt})` })),
  ]);
  const already = before[0]?.n ?? 0;
  const now = after[0]?.n ?? 0;
  return { added: now - already, already, left: Math.max(0, (open[0]?.n ?? 0) - now) };
}

/** Out of someone's Library, playlists and history. `by` other than themselves: only what they share with `me`. */
export async function removeVideos(db: Db, me: Viewer, keys: readonly string[], ownerId = me.id): Promise<number> {
  const theirs = sql`i.owner_id = ${ownerId} AND i.video_id IN ${inList(keys)} AND ${listedItem(me)}`;
  const which = sql`(SELECT i.video_id FROM items i WHERE ${theirs})`;
  const [found] = await batch(db, [
    read<{ n: number }>(sql`SELECT count(*) AS n FROM items i WHERE ${theirs}`),
    change(sql`DELETE FROM playlist_videos WHERE video_id IN ${which}
      AND playlist_id IN (SELECT id FROM playlists WHERE owner_id = ${ownerId})`),
    change(sql`DELETE FROM progress WHERE user_id = ${ownerId} AND video_id IN ${which}`),
    change(sql`DELETE FROM items WHERE id IN (SELECT i.id FROM items i WHERE ${theirs})`),
  ]);
  return found[0]?.n ?? 0;
}

/** A name of their own for a video, null for the one it came with. It works for one inside a folder they follow too. */
export const rename = (ownerId: number, key: string, title: string | null) =>
  sql`INSERT INTO items (id, owner_id, video_id, title, visibility, share_key, added_at)
    VALUES (${randomId(16)}, ${ownerId}, ${key}, ${title}, 'private', ${randomId(20)}, ${Date.now()})
    ON CONFLICT (owner_id, video_id) DO UPDATE SET title = excluded.title`;
