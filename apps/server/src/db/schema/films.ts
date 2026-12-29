import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './accounts.ts';
import { at } from './columns.ts';
import { videos } from './library.ts';

// Owner: the library thread.

// Every object in R2, whatever made it: the quota and the storage page read this and nothing else.
export const objects = sqliteTable(
  'objects',
  {
    key: text('key').primaryKey(),
    what: text('what', { enum: ['copy', 'audio'] }).notNull(),
    size: integer('size').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [index('objects_what').on(t.what)],
);
export const audioTracks = sqliteTable(
  'audio_tracks',
  {
    id: text('id').primaryKey(),
    ownerId: integer('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    objectKey: text('object_key')
      .notNull()
      .references(() => objects.key),
    contentType: text('content_type').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    index('audio_tracks_video').on(t.videoId, t.ownerId),
    index('audio_tracks_owner').on(t.ownerId),
    index('audio_tracks_object').on(t.objectKey),
  ],
);
