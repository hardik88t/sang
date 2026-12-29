import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { at } from './columns.ts';
import { items } from './library.ts';

// Owner: the library thread.

// Sound someone brought to a video of theirs. It goes with the video when that leaves their Library, and a trigger then
// puts its file in `leaving`.
export const sounds = sqliteTable(
  'sounds',
  {
    id: text('id').primaryKey(),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    type: text('type'), // what its first bytes say it is; NULL: they aren't here yet
    bytes: integer('bytes').notNull(), // all of it, also while it's still coming
    piece: integer('piece').notNull(), // the size of the objects it's kept as, but for the last
    ready: integer('ready', { mode: 'boolean' }).notNull().default(false),
    heardAt: at('heard_at').notNull(), // when the last piece came
  },
  (t) => [index('sounds_item').on(t.itemId)],
);
