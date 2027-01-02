import type { Deed, OwnEmojis, Stayed } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { at } from './columns.ts';

export const users = sqliteTable('users', {
  // Never given out twice: addresses signed for an account that is gone must not open for the next one.
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique(), // lowercase
  passHash: text('pass_hash').notNull(), // names its own algorithm and cost: scrypt$14$8$5$salt$hash
  role: text('role', { enum: ['admin', 'user'] })
    .notNull()
    .default('user'),
  trusted: integer('trusted', { mode: 'boolean' }).notNull().default(false),
  createdAt: at('created_at').notNull(),
  /** What became of their things on the Sang before this one. none: they had none there. */
  bringing: text('bringing', { enum: ['none', 'waiting', 'done', 'failed'] })
    .notNull()
    .default('none'),
  /** What of those couldn't come along. */
  stayed: text('stayed', { mode: 'json' }).$type<Stayed>(),
  /** Their reactions. NULL: they never set them up. */
  emojis: text('emojis', { mode: 'json' }).$type<OwnEmojis & { at: number }>(),
});
export const sessions = sqliteTable(
  'sessions',
  {
    /** For the person's own list of devices, and what sockets carry; not a secret. */
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    device: text('device').notNull().default(''), // "Chrome on Android": for the person's own list
    createdAt: at('created_at').notNull(),
    seenAt: at('seen_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    /** Until then a new password may be set without the old one: they came in by a sign-in link. */
    resetUntil: at('reset_until').notNull().default(0),
  },
  (t) => [index('sessions_user').on(t.userId), index('sessions_expires').on(t.expiresAt)],
);
// Links that let someone in, once: an invite to make an account, or a sign-in link for one.
export const links = sqliteTable(
  'links',
  {
    tokenHash: text('token_hash').primaryKey(), // the link itself is shown once, when it's made
    id: text('id').notNull().unique(), // to take it back by
    kind: text('kind', { enum: ['invite', 'signin'] }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }), // whom it signs in; NULL: an invite
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    usedAt: at('used_at'), // a used one stays until it runs out, so its page can say so
    usedBy: integer('used_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('links_user').on(t.userId),
    index('links_expires').on(t.expiresAt),
    index('links_by').on(t.createdBy),
    index('links_used_by').on(t.usedBy),
    check('links_whom', sql`(${t.kind} = 'signin') = (${t.userId} IS NOT NULL)`),
  ],
);
export const attempts = sqliteTable(
  'attempts',
  {
    key: text('key').primaryKey(), // a name, an address, or the two together: limits/attempts.ts
    count: integer('count').notNull(),
    nextAt: at('next_at').notNull(), // when the next try is let through
    until: at('until').notNull(),
  },
  (t) => [index('attempts_until').on(t.until)],
);
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
});
/** What admins did, for 90 days. Never the name of a private room or film. */
export const adminLog = sqliteTable('admin_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: at('at').notNull(),
  // Names, not accounts: what someone did stays readable after they are gone.
  by: text('by').notNull(),
  what: text('what').$type<Deed>().notNull(),
  whom: text('whom'),
  detail: text('detail'),
});
