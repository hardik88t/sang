import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { users } from './accounts.ts';
import { at, level } from './columns.ts';
import { kept } from './kept.ts';

/** What's known of a video's file. All of it may be missing. */
export interface VideoInfo {
  size?: number;
  /** Another one when the file changed. */
  version?: string;
  /** What it's called where it comes from, with its kind. */
  file?: string;
  type?: string;
  /** What its first bytes say it is. */
  format?: string;
  /** Seconds. */
  duration?: number;
  /** When its site was asked. */
  askedAt?: number;
  /** Its link may open only once, and until then the object of this job has it open: `kept/hold.ts`. */
  held?: { job: string; until: number };
}

// One row per film in the whole Sang, whoever has it. Never shown by id alone: access comes from items, playlists and rooms.
export const videos = sqliteTable(
  'videos',
  {
    id: text('id').primaryKey(), // 16 hex, random
    kind: text('kind', { enum: ['drive', 'youtube', 'link', 'zip', 'sang'] }).notNull(),
    ref: text('ref').notNull(), // file id, video id, the link, <source>/<n>, or an id in `kept`
    title: text('title').notNull(), // the one it came with
    info: text('info', { mode: 'json' }).$type<VideoInfo>().notNull().default({}),
    fails: integer('fails').notNull().default(0),
    failedAt: at('failed_at').notNull().default(0),
    createdAt: at('created_at').notNull(),
    keptId: text('kept_id').references(() => kept.id, { onDelete: 'set null' }), // Sang's own copy, if there is one
  },
  (t) => [uniqueIndex('videos_ref').on(t.kind, t.ref), index('videos_kept').on(t.keptId)],
);
// Someone's Library: a film they added, played or put in a playlist.
export const items = sqliteTable(
  'items',
  {
    id: text('id').primaryKey(),
    ownerId: integer('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id),
    title: text('title'), // their own name for it; NULL: the film's
    visibility: level().default('private'),
    shareKey: text('share_key').notNull().unique(),
    addedAt: at('added_at').notNull(),
  },
  (t) => [
    uniqueIndex('items_once').on(t.ownerId, t.videoId),
    index('items_recent').on(t.ownerId, t.addedAt),
    index('items_video').on(t.videoId),
    index('items_public').on(t.addedAt).where(sql`${t.visibility} = 'public'`),
  ],
);
export const itemOpeners = sqliteTable(
  'item_openers',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    openedAt: at('opened_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] }), index('item_openers_item').on(t.itemId)],
);
/** Places people marked in a film, each for themselves. */
export const marks = sqliteTable(
  'marks',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    at: integer('at').notNull(), // seconds into the film
  },
  (t) => [primaryKey({ columns: [t.userId, t.videoId, t.at] }), index('marks_video').on(t.videoId)],
);
export const progress = sqliteTable(
  'progress',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id),
    position: integer('position').notNull().default(0), // seconds
    duration: integer('duration'),
    watched: integer('watched', { mode: 'boolean' }).notNull().default(false),
    playedAt: at('played_at'), // NULL: only marked by hand, so not in the history
    updatedAt: at('updated_at').notNull(),
    // Taken out of the history: it stays out, also while a room plays on, until they open it again.
    forgotten: integer('forgotten', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.videoId] }),
    index('progress_recent').on(t.userId, t.playedAt),
    index('progress_video').on(t.videoId),
  ],
);

// A Drive folder, a YouTube playlist or a zip, listed once for everyone who follows it.
export const sources = sqliteTable(
  'sources',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['drive_folder', 'youtube_playlist', 'zip'] }).notNull(),
    ref: text('ref').notNull(), // never sent to a page for a zip
    name: text('name').notNull(),
    size: integer('size').notNull().default(0),
    partial: text('partial', { enum: ['nokey', 'off', 'blocked', 'limit', 'refused', 'long'] }),
    listedAt: at('listed_at').notNull(),
    checkedAt: at('checked_at').notNull(), // last asked, whatever the answer
    problem: text('problem'), // what the last ask said, when it failed
  },
  (t) => [uniqueIndex('sources_ref').on(t.kind, t.ref)],
);
export const sourceVideos = sqliteTable(
  'source_videos',
  {
    sourceId: text('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id),
    position: integer('position').notNull(),
    path: text('path').notNull(), // "Show/Season 1/Ep 1.mp4"
    entry: text('entry', { mode: 'json' }), // zip only: where its bytes are
  },
  (t) => [
    primaryKey({ columns: [t.sourceId, t.videoId] }),
    index('source_videos_order').on(t.sourceId, t.position),
    index('source_videos_video').on(t.videoId),
  ],
);
export const playlists = sqliteTable(
  'playlists',
  {
    id: text('id').primaryKey(),
    ownerId: integer('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sourceId: text('source_id').references(() => sources.id), // NULL: someone's own list
    visibility: level().default('private'),
    shareKey: text('share_key').notNull().unique(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    index('playlists_owner').on(t.ownerId, t.createdAt),
    uniqueIndex('playlists_source').on(t.ownerId, t.sourceId).where(sql`${t.sourceId} IS NOT NULL`),
    index('playlists_of_source').on(t.sourceId),
    index('playlists_public').on(t.createdAt).where(sql`${t.visibility} = 'public'`),
  ],
);
export const playlistVideos = sqliteTable(
  'playlist_videos',
  {
    playlistId: text('playlist_id')
      .notNull()
      .references(() => playlists.id, { onDelete: 'cascade' }),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id),
    position: real('position').notNull(), // between its neighbours, so a move writes one row
    addedAt: at('added_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playlistId, t.videoId] }),
    index('playlist_videos_order').on(t.playlistId, t.position),
    index('playlist_videos_video').on(t.videoId),
  ],
);
export const playlistHidden = sqliteTable(
  'playlist_hidden',
  {
    playlistId: text('playlist_id')
      .notNull()
      .references(() => playlists.id, { onDelete: 'cascade' }),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.playlistId, t.videoId] }), index('playlist_hidden_video').on(t.videoId)],
);
export const playlistOpeners = sqliteTable(
  'playlist_openers',
  {
    playlistId: text('playlist_id')
      .notNull()
      .references(() => playlists.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    openedAt: at('opened_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.playlistId] }), index('playlist_openers_playlist').on(t.playlistId)],
);
