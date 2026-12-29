import type { FailureCode, File, FilmFacts, Half, JobKind, JobState, Step } from '@sang/film-jobs';
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './accounts.ts';
import { at } from './columns.ts';

// Owner: the storage thread. Films kept in Sang's own bucket.

// One film in the bucket. Several videos may point at the same one: it's the same film by two links.
// Its files are all in the folder films/<id>. When a row goes, a trigger puts that folder in `leaving`.
export const kept = sqliteTable(
  'kept',
  {
    id: text('id').primaryKey(), // 16 hex, random
    ownerId: integer('owner_id').references(() => users.id, { onDelete: 'set null' }), // who asked for it
    state: text('state', { enum: ['coming', 'ready', 'part', 'failed'] }).notNull(),
    why: text('why').$type<FailureCode>(), // why it failed
    /** What it takes in the bucket, or was promised while something is made of it. */
    bytes: integer('bytes').notNull(),
    // What it is, once some of it can be played.
    file: text('file', { mode: 'json' }).$type<File>(),
    type: text('type'),
    version: text('version'),
    seconds: integer('seconds'),
    height: integer('height'),
    audio: text('audio', { mode: 'json' }).$type<FilmFacts['audio']>(),
    chapters: text('chapters', { mode: 'json' }).$type<FilmFacts['chapters']>(),
    captions: text('captions', { mode: 'json' }).$type<FilmFacts['captions']>(),
    poster: text('poster'),
    print: text('print'), // the same for the same film
    half: text('half', { mode: 'json' }).$type<Half>(), // what's needed to go on with one that stopped partway
    note: text('note').$type<FailureCode>(), // why it's only there as it came
    keep: text('keep', { enum: ['auto', 'week', 'month', 'forever'] })
      .notNull()
      .default('auto'),
    until: at('until'), // for a week or a month; `auto` is worked out from `since`
    createdAt: at('created_at').notNull(),
    since: at('since'), // when it was finished
    usedAt: at('used_at').notNull(),
  },
  (t) => [index('kept_owner').on(t.ownerId), index('kept_print').on(t.print)],
);

// A copy of what each job's Durable Object says of itself, for lists. The truth is in the object.
export const filmJobs = sqliteTable(
  'film_jobs',
  {
    id: text('id').primaryKey(), // also the name of its object
    film: text('film').notNull(), // in `kept`
    of: text('of'), // the film it's made from, when that's another one
    kind: text('kind').$type<JobKind>().notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    state: text('state').$type<JobState>().notNull(),
    step: text('step').$type<Step>().notNull(),
    pct: integer('pct').notNull().default(0),
    why: text('why').$type<FailureCode>(),
    detail: text('detail'), // for the log and the admin, never for a page
    wakeAt: at('wake_at'),
    placed: integer('placed', { mode: 'boolean' }).notNull().default(false), // it has one of the places there are
    // Nobody reads or writes it any more. It goes with the next migration here: the version before this one still wrote it.
    canGoOn: integer('can_go_on', { mode: 'boolean' }).notNull().default(false),
    createdAt: at('created_at').notNull(),
    startedAt: at('started_at'),
    endedAt: at('ended_at'),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    index('film_jobs_film').on(t.film, t.createdAt),
    index('film_jobs_of').on(t.of),
    index('film_jobs_going').on(t.endedAt, t.userId),
  ],
);

// Files nobody needs any more, which still take their space until they are erased.
export const leaving = sqliteTable('leaving', {
  name: text('name').primaryKey(), // an object, or what a row of objects starts with
  bytes: integer('bytes').notNull(),
  at: at('at').notNull(), // not before
});

// How long the converter worked, for the month's limit: kept/hours.ts.
export const converterTime = sqliteTable('converter_time', {
  month: text('month').primaryKey(), // 2026-12
  seconds: real('seconds').notNull(), // of one processor
});
