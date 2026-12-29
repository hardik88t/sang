import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { at } from './columns.ts';

// Owner: the sign-in thread.

export const users = sqliteTable('users', {
  id: integer('id').primaryKey(),
  username: text('username').notNull().unique(), // lowercase
  passHash: text('pass_hash').notNull(), // names its own algorithm and cost: scrypt$14$8$5$salt$hash
  role: text('role', { enum: ['admin', 'user'] })
    .notNull()
    .default('user'),
  trusted: integer('trusted', { mode: 'boolean' }).notNull().default(false),
  createdAt: at('created_at').notNull(),
});
export const sessions = sqliteTable(
  'sessions',
  {
    /** For the person's own list of devices; not a secret. */
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    device: text('device').notNull().default(''), // "Chrome on Android": for the person's own list
    createdAt: at('created_at').notNull(),
    seenAt: at('seen_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [index('sessions_user').on(t.userId), index('sessions_expires').on(t.expiresAt)],
);
// Every link that works by a secret word: an invite, a sign-in link, a TV's film.
export const links = sqliteTable(
  'links',
  {
    tokenHash: text('token_hash').primaryKey(),
    kind: text('kind', { enum: ['invite', 'signin', 'cast'] }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }), // whom it signs in or acts for; NULL: an invite
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    film: text('film'), // cast only
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [index('links_user').on(t.userId), index('links_expires').on(t.expiresAt), index('links_by').on(t.createdBy)],
);
export const attempts = sqliteTable('attempts', {
  // wrong tries, by account, address and pair
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  until: at('until').notNull(),
});
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
});
