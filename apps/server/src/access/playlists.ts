import type { Viewer } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { playlists } from '../db/schema/index.ts';
import { onTheirPages } from './rules.ts';

// The rule of rules.ts as conditions for a query on playlists: one of them, a list and a change all ask this.
// `p` is the playlists table under the name it has in that query.

export type Who = Pick<Viewer, 'id' | 'role'>;
export const playlistsAs = (name: string) => alias(playlists, name);
export type Playlists = ReturnType<typeof playlistsAs>;
const P = playlistsAs('p');

/** It's on their pages. */
export const listedPlaylist = (who: Pick<Who, 'id'>, p: Playlists = P): SQL =>
  onTheirPages(
    who,
    p,
    sql`EXISTS (SELECT 1 FROM playlist_openers po WHERE po.user_id = ${who.id} AND po.playlist_id = ${p.id})`,
  );

/**
 * The ids to look through for `listedPlaylist`: found by index, so a list costs what's on their pages and not
 * what's in all of Sang. UNION ALL, because UNION makes SQLite walk the whole table.
 */
export const nearPlaylists = ({ id }: Pick<Who, 'id'>): SQL =>
  sql`(SELECT id FROM playlists WHERE owner_id = ${id} UNION ALL SELECT id FROM playlists WHERE visibility = 'public'
    UNION ALL SELECT playlist_id FROM playlist_openers WHERE user_id = ${id})`;

/** It's chosen for a room this person has been let into, by someone who may still open it themselves. */
const chosenForThem = ({ id }: Pick<Who, 'id'>, p: Playlists): SQL =>
  sql`EXISTS (SELECT 1 FROM room_playlists rp JOIN rooms r ON r.id = rp.room_id
    JOIN room_members m ON m.room_id = r.id AND m.user_id = ${id}
    WHERE rp.playlist_id = ${p.id} AND r.chosen
      AND (m."is" = 'added' OR (m."is" = 'visitor' AND r.visibility IN ('public', 'unlisted')))
      AND (${p.ownerId} = r.owner_id OR (${p.visibility} = 'unlisted' AND EXISTS (SELECT 1 FROM playlist_openers ro
        WHERE ro.user_id = r.owner_id AND ro.playlist_id = ${p.id}))))`;

export const openPlaylist = (who: Pick<Who, 'id'>, p: Playlists = P): SQL =>
  sql`(${listedPlaylist(who, p)} OR ${chosenForThem(who, p)})`;
