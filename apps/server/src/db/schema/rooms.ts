import type { RoomRulesOwn } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './accounts.ts';
import { at, level } from './columns.ts';
import { playlists } from './library.ts';

// Owner: the lead thread.

export interface RoomNow {
  people: string[];
  film: { key: string; title: string; thumb: string | null; playing: boolean } | null;
}

export const rooms = sqliteTable(
  'rooms',
  {
    /** Never changes: names the room's Durable Object. Only the admin's page has it, to close a room without its link. */
    id: text('id').primaryKey(),
    /** What its address ends with: its name and 8 random letters. */
    link: text('link').notNull().unique(),
    ownerId: integer('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    visibility: level().default('unlisted'),
    /** false: it goes once it has been empty for 15 minutes. */
    kept: integer('kept', { mode: 'boolean' }).notNull().default(true),
    /** true: only the playlists in `room_playlists`. false: everyone their own. */
    chosen: integer('chosen', { mode: 'boolean' }).notNull().default(false),
    maxPeople: integer('max_people'),
    rules: text('rules', { mode: 'json' }).$type<RoomRulesOwn>().notNull().default({}),
    /** Who and what is in it now. Written by the room itself, for the lobby. */
    now: text('now', { mode: 'json' }).$type<RoomNow>().notNull().default({ people: [], film: null }),
    createdAt: at('created_at').notNull(),
    usedAt: at('used_at').notNull(),
  },
  (t) => [
    index('rooms_owner').on(t.ownerId),
    index('rooms_public').on(t.usedAt).where(sql`${t.visibility} = 'public'`),
    check('rooms_max', sql`${t.maxPeople} IS NULL OR ${t.maxPeople} >= 2`),
  ],
);

// What one person is to one room. One row, so nobody can be added and blocked at once.
export const roomMembers = sqliteTable(
  'room_members',
  {
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    is: text('is', { enum: ['visitor', 'added', 'blocked'] }).notNull(), // visitor: opened its link
    openedAt: at('opened_at'),
    changedAt: at('changed_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roomId] }), index('room_members_room').on(t.roomId, t.is)],
);
export const roomPlaylists = sqliteTable(
  'room_playlists',
  {
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    playlistId: text('playlist_id')
      .notNull()
      .references(() => playlists.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.playlistId] }), index('room_playlists_playlist').on(t.playlistId)],
);
