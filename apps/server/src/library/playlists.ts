import { randomId } from '@sang/kit';
import { placeBetween } from '@sang/library';
import type { PlaylistCard, PlaylistDetails, Viewer, Visibility } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { listedPlaylist, nearPlaylists, openPlaylist, playlistsAs } from '../access/playlists.ts';
import { may, type Role, roleOf } from '../access/rules.ts';
import { notHidden } from '../access/videos.ts';
import { batch, change } from '../core/batch.ts';
import type { Db } from '../core/db.ts';
import { gone, refuse } from '../core/errors.ts';
import { each, inList, type PlaylistRow, toPlaylist } from './rows.ts';

const MOST_PLAYLISTS = 100;
const MOST_LISTED = 300;

const members = sql`(SELECT video_id, position FROM playlist_videos WHERE playlist_id = p.id
  UNION ALL SELECT video_id, position FROM source_videos WHERE source_id = p.source_id)`;
const shown = sql`NOT EXISTS (SELECT 1 FROM playlist_hidden h WHERE h.playlist_id = p.id AND h.video_id = inside.video_id)`;

const inside = { id: sql`inside.video_id` };
export const selectPlaylists = (me: Viewer, where: SQL, having: readonly string[] = []): SQL =>
  sql`SELECT p.id, p.name, p.owner_id AS ownerId, u.username AS owner, p.visibility, p.share_key AS shareKey,
      p.created_at AS createdAt, p.source_id AS sourceId, s.kind AS follows, s.ref, s.partial,
      s.listed_at AS listedAt, s.checked_at AS checkedAt, s.problem, ${listedPlaylist(me)} AS listed,
      (SELECT count(*) FROM ${members} inside WHERE ${shown}) AS videos,
      (SELECT count(*) FROM ${members} inside WHERE NOT ${shown}) AS hidden,
      (SELECT SUM(v.info ->> 'duration') FROM ${members} inside JOIN videos v ON v.id = inside.video_id WHERE ${shown}) AS length,
      (SELECT json_group_array(json_array(kind, ref)) FROM (SELECT v.kind, v.ref FROM ${members} inside
        JOIN videos v ON v.id = inside.video_id WHERE ${shown} ORDER BY inside.position LIMIT 3)) AS firsts,
      ${
        having.length
          ? sql`(SELECT count(*) FROM ${members} inside
        WHERE inside.video_id IN ${inList(having)} AND ${notHidden(me, playlistsAs('p'), inside)})`
          : sql`0`
      } AS has
    FROM playlists p JOIN users u ON u.id = p.owner_id LEFT JOIN sources s ON s.id = p.source_id
    WHERE ${where}`;

export interface FoundPlaylist {
  row: PlaylistRow;
  role: Role;
}

/** One playlist, if this person may open it. */
export async function findPlaylist(db: Db, me: Viewer, id: string): Promise<FoundPlaylist> {
  const [row] = await db.all<PlaylistRow>(selectPlaylists(me, sql`p.id = ${id} AND ${openPlaylist(me)}`));
  // Whoever sees it only because a room shows it is a guest, the admin too.
  const role = row?.listed ? roleOf(me, row, 'opened', false) : null;
  return row ? { row, role: role ?? 'guest' } : gone('playlist');
}

/** One they may change. */
export async function managePlaylist(db: Db, me: Viewer, id: string): Promise<FoundPlaylist> {
  const found = await findPlaylist(db, me, id);
  return may('playlist', found.role, 'change')
    ? found
    : refuse('not_allowed', 'Only whoever made the playlist can change it');
}

const WHAT = { drive_folder: 'its Drive folder', youtube_playlist: 'the YouTube playlist' } as const;
/** One whose videos they may choose: not one that follows something. */
export async function ownList(db: Db, me: Viewer, id: string): Promise<FoundPlaylist> {
  const found = await managePlaylist(db, me, id);
  const { follows } = found.row;
  if (!follows) return found;
  return refuse(
    'not_allowed',
    follows === 'zip'
      ? 'This playlist shows what’s in the zip, so it can’t be changed here. To make a list of your own, save its videos to one of your playlists'
      : `This playlist shows what’s in ${WHAT[follows]}, so change it there. To make a list of your own, save its videos to one of your playlists`,
  );
}

/** Theirs, the public ones, and those whose link they opened. */
export async function listPlaylists(db: Db, me: Viewer, having: readonly string[]): Promise<PlaylistCard[]> {
  const where = sql`p.id IN ${nearPlaylists(me)} AND ${listedPlaylist(me)} ORDER BY p.created_at DESC LIMIT ${MOST_LISTED}`;
  return (await db.all<PlaylistRow>(selectPlaylists(me, where, having))).map((row) => toPlaylist(me, row));
}

/** What a room shows: the playlists its owner chose, or null when everyone sees their own. */
export async function roomPlaylistsOf(
  db: Db,
  me: Viewer,
  room: { id: string; ownerId: number; chosen: boolean },
): Promise<PlaylistCard[] | null> {
  if (!room.chosen) return null;
  const rows = await db.all<PlaylistRow>(
    selectPlaylists(
      me,
      sql`p.id IN (SELECT playlist_id FROM room_playlists WHERE room_id = ${room.id}) AND ${listedPlaylist({ id: room.ownerId })}
      ORDER BY (SELECT position FROM room_playlists WHERE room_id = ${room.id} AND playlist_id = p.id)`,
    ),
  );
  return rows.map((row) => toPlaylist(me, row));
}

export function playlistDetails(me: Viewer, { row, role }: FoundPlaylist): PlaylistDetails {
  const { follows, ref } = row;
  const page =
    follows === 'drive_folder'
      ? `https://drive.google.com/drive/folders/${ref}`
      : follows === 'youtube_playlist'
        ? `https://www.youtube.com/playlist?list=${ref}`
        : null;
  return {
    ...toPlaylist(me, row),
    role,
    // With its link they'd keep it after the room lets go of it.
    share: row.listed ? row.shareKey : null,
    length: row.length ?? 0,
    hidden: role === 'guest' ? 0 : row.hidden,
    source: follows && { page, partial: row.partial, listedAt: row.listedAt ?? 0, problem: row.problem },
  };
}

/** A new playlist, or null when they have as many as there may be. */
export async function makePlaylist(
  db: Db,
  me: Viewer,
  {
    name,
    visibility = 'private',
    sourceId = null,
  }: { name: string; visibility?: Visibility | undefined; sourceId?: string | null },
): Promise<string> {
  const id = randomId(16);
  const { meta } = await db.run(
    sql`INSERT INTO playlists (id, owner_id, name, source_id, visibility, share_key, created_at)
      SELECT ${id}, ${me.id}, ${name}, ${sourceId}, ${visibility}, ${randomId(20)}, ${Date.now()}
      WHERE (SELECT count(*) FROM playlists WHERE owner_id = ${me.id}) < ${MOST_PLAYLISTS}`,
  );
  return meta.changes ? id : refuse('full', 'That’s a lot of playlists: delete one first');
}

/** Takes the playlist away. The list of what it followed goes too when nobody else follows it. */
export async function deletePlaylist(db: Db, { id, sourceId }: PlaylistRow) {
  await batch(db, [
    change(sql`DELETE FROM playlists WHERE id = ${id}`),
    change(sql`DELETE FROM sources WHERE id = ${sourceId}
      AND NOT EXISTS (SELECT 1 FROM playlists p WHERE p.source_id = sources.id)`),
  ]);
}

const places = sql`playlist_videos`;
/** Moves one video behind another, or to the top. Writes one row, unless the numbers between two have run out. */
export async function moveVideo(db: Db, playlistId: string, key: string, after: string | null) {
  if (key === after) return;
  for (const again of [true, false]) {
    const here = sql`playlist_id = ${playlistId} AND video_id <> ${key}`;
    const [at] = await db.all<{ found: number; before: number | null; next: number | null }>(
      after === null
        ? sql`SELECT EXISTS (SELECT 1 FROM ${places} WHERE playlist_id = ${playlistId} AND video_id = ${key}) AS found,
            NULL AS before, (SELECT MIN(position) FROM ${places} WHERE ${here}) AS next`
        : sql`SELECT EXISTS (SELECT 1 FROM ${places} WHERE playlist_id = ${playlistId} AND video_id = ${key}) AS found,
            a.position AS before, (SELECT MIN(position) FROM ${places} WHERE ${here} AND position > a.position) AS next
          FROM ${places} a WHERE a.playlist_id = ${playlistId} AND a.video_id = ${after}`,
    );
    if (!at?.found) return refuse('gone', 'That video isn’t in this playlist any more');
    const place = placeBetween(at.before, at.next);
    if (place !== null) {
      await db.run(
        sql`UPDATE ${places} SET position = ${place} WHERE playlist_id = ${playlistId} AND video_id = ${key}`,
      );
      return;
    }
    if (again) await db.run(renumber(playlistId));
  }
}
const renumber = (playlistId: string) =>
  sql`UPDATE playlist_videos SET position = n.place FROM (SELECT video_id, 1024 * ROW_NUMBER() OVER (ORDER BY position) AS place
      FROM playlist_videos WHERE playlist_id = ${playlistId}) n
    WHERE playlist_videos.playlist_id = ${playlistId} AND playlist_videos.video_id = n.video_id`;

export const hideVideos = (playlistId: string, keys: readonly string[], hidden: boolean) =>
  hidden
    ? sql`INSERT INTO playlist_hidden (playlist_id, video_id) SELECT ${playlistId}, v.id FROM ${each(keys)} k
        JOIN videos v ON v.id = k.value WHERE true ON CONFLICT DO NOTHING`
    : sql`DELETE FROM playlist_hidden WHERE playlist_id = ${playlistId} AND video_id IN ${inList(keys)}`;

export async function takeOut(db: Db, playlistId: string, keys: readonly string[]): Promise<number> {
  const { meta } = await db.run(
    sql`DELETE FROM playlist_videos WHERE playlist_id = ${playlistId} AND video_id IN ${inList(keys)}`,
  );
  return meta.changes;
}
