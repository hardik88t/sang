import { type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { items, videos } from '../db/schema/index.ts';
import { listedPlaylist, openPlaylist, type Playlists, playlistsAs, type Who } from './playlists.ts';
import { onTheirPages } from './rules.ts';

// Who may play a video and see what it is, as conditions for a query. Someone may when
//   it's in their Library, or someone shares it by itself, or
//   it's in a playlist they may open and isn't hidden there.
// What is on or next in a room is open to whoever is in that room now, while whoever brought it may play it
// themselves: films/open.ts asks the room.

export const itemsAs = (name: string) => alias(items, name);
export type Items = ReturnType<typeof itemsAs>;
export const videosAs = (name: string) => alias(videos, name);
export type Videos = ReturnType<typeof videosAs>;
const [I, V] = [itemsAs('i'), videosAs('v')];

/** Someone's video by itself. One in a playlist of theirs is always private here: the playlist decides. */
export const listedItem = (who: Pick<Who, 'id'>, i: Items = I): SQL =>
  onTheirPages(
    who,
    i,
    sql`EXISTS (SELECT 1 FROM item_openers io WHERE io.user_id = ${who.id} AND io.item_id = ${i.id})`,
  );
/** The ids to look through for the ones that others share. */
export const nearSharedItems = ({ id }: Pick<Who, 'id'>): SQL =>
  sql`(SELECT id FROM items WHERE visibility = 'public'
    UNION ALL SELECT item_id FROM item_openers WHERE user_id = ${id})`;

/**
 * A film inside a zip has no address of its own, so having it on a list proves nothing: whoever shares it must
 * have the zip. Without this, a film someone saw once would stay open to them after its owner took it back.
 */
export const mayGive = (ownerId: SQL, v: Videos = V): SQL =>
  sql`(${v.kind} <> 'zip' OR EXISTS (SELECT 1 FROM source_videos zv JOIN playlists zp ON zp.source_id = zv.source_id
    WHERE zv.video_id = ${v.id} AND zp.owner_id = ${ownerId}))`;

/** Hidden videos are left out for all but those who manage the playlist: not the admin who sees it only in a room. */
export const notHidden = (who: Who, p: Playlists, v: { id: SQLWrapper } = V): SQL =>
  sql`(${who.role === 'admin' ? listedPlaylist(who, p) : sql`${p.ownerId} = ${who.id}`} OR NOT EXISTS (SELECT 1
    FROM playlist_hidden ph WHERE ph.playlist_id = ${p.id} AND ph.video_id = ${v.id}))`;

const [OF_ITEM, OF_LIST] = [itemsAs('ai'), playlistsAs('ap')];
/** `giver`: thanks to this one alone, for what goes with a video only where its owner shares it. */
export const openVideo = (who: Who, v: Videos = V, giver?: SQL): SQL => {
  const from = (ownerId: SQL) => (giver ? sql`${ownerId} = ${giver}` : sql`true`);
  return sql`(EXISTS (SELECT 1 FROM items ai WHERE ai.video_id = ${v.id} AND ${from(sql`ai.owner_id`)}
      AND ${listedItem(who, OF_ITEM)} AND ${mayGive(sql`ai.owner_id`, v)})
    OR EXISTS (SELECT 1 FROM playlist_videos apv JOIN playlists ap ON ap.id = apv.playlist_id
      WHERE apv.video_id = ${v.id} AND ${from(sql`ap.owner_id`)} AND ${openPlaylist(who, OF_LIST)}
        AND ${mayGive(sql`ap.owner_id`, v)} AND ${notHidden(who, OF_LIST, v)})
    OR EXISTS (SELECT 1 FROM source_videos asv JOIN playlists ap ON ap.source_id = asv.source_id
      WHERE asv.video_id = ${v.id} AND ${from(sql`ap.owner_id`)} AND ${openPlaylist(who, OF_LIST)}
        AND ${notHidden(who, OF_LIST, v)}))`;
};
