import * as z from 'zod/mini';
import { FilmWork } from './kept.ts';
import { route } from './route.ts';

// Owner: the storage thread. The films Sang keeps, as the admin sees and clears them.

export const StoredFilm = z.object({
  id: z.string(),
  /** Whoever asked for it; null: their account is gone. */
  by: z.nullable(z.string()),
  /** Null: it's someone's private film. The admin sees whose it is and what it takes, and nothing more. */
  film: z.nullable(
    z.object({
      key: z.string(),
      title: z.string(),
      thumb: z.nullable(z.string()),
      /** Seconds. */
      length: z.nullable(z.number()),
      /** The zip it came out of. */
      zip: z.nullable(z.string()),
    }),
  ),
  state: z.enum(['coming', 'ready', 'part', 'failed']),
  /** Why it failed. For one that's ready: why it couldn't be made smaller. */
  why: z.nullable(z.string()),
  /** It can be made smaller now. */
  canShrink: z.boolean(),
  /** What it takes, or was promised while it's on its way. */
  bytes: z.number(),
  addedAt: z.number(),
  /** null: it stays. */
  goesAt: z.nullable(z.number()),
  /** `month` and `forever` are never cleared to make room. */
  keep: z.enum(['auto', 'week', 'month', 'forever']),
  /** In how many Libraries it is. */
  libraries: z.number(),
  /** Someone watched it a moment ago. */
  lately: z.boolean(),
  work: z.nullable(FilmWork),
});
export type StoredFilm = z.infer<typeof StoredFilm>;

export const Storage = z.object({
  films: z.array(StoredFilm),
  /** There are more like these than asked for. */
  more: z.boolean(),
  /** All there are, whatever was asked for. */
  total: z.number(),
  used: z.number(),
  limit: z.number(),
  /** Seconds of processor time that converting films took this month, and may take. null: there is no converter. */
  converting: z.nullable(z.object({ used: z.number(), limit: z.number() })),
  /** What of it is people's own sound tracks. */
  sounds: z.number(),
  /** Who has how much, most first. null: accounts that are gone. */
  people: z.array(z.object({ name: z.nullable(z.string()), bytes: z.number(), films: z.number() })),
});
export type Storage = z.infer<typeof Storage>;

/** How small: so many lines, as small as that goes, or so many bytes. `everywhere`: also on old devices, but larger. */
export const Smaller = z.union([
  z.object({ height: z.literal([480, 720, 1080]), everywhere: z.boolean() }),
  z.object({ most: z.literal([2e9, 3e9]) }),
]);
export type Smaller = z.infer<typeof Smaller>;

/** What a film can be made into. */
export const Ways = z.object({
  /** What it takes now. */
  bytes: z.number(),
  /** `seconds`: about how much converting that is. */
  ways: z.array(z.object({ to: Smaller, seconds: z.number() })),
  /** Seconds of converting that are left for this, this month. */
  left: z.number(),
  /** The large one can stay beside it. Not for someone's private film: the small one would be the admin's. */
  both: z.boolean(),
});
export type Ways = z.infer<typeof Ways>;

/** What cleaning up would delete now. */
export const Clearing = z.object({
  /**
   * past: their time is over. failed: they never got here. twice: the same film is there once more. unwanted: in
   * nobody's Library. files: what no film needs any more.
   */
  groups: z.array(
    z.object({
      why: z.enum(['past', 'failed', 'twice', 'unwanted', 'files']),
      count: z.number(),
      bytes: z.number(),
    }),
  ),
  bytes: z.number(),
  /** Goes back in, so that nothing goes that wasn't in the question. */
  ids: z.array(z.string()),
});
export type Clearing = z.infer<typeof Clearing>;

const admins = { auth: 'admin' } as const;

export const storage = {
  look: route('GET', '/api/admin/storage', {
    ...admins,
    in: z.object({
      sort: z.optional(z.enum(['new', 'old', 'large', 'small', 'who'])),
      /** Only what this account asked for. */
      by: z.optional(z.string()),
      /** Only what is never cleared to make room. */
      pinned: z.optional(z.literal('yes')),
      /** How many at most. */
      n: z.optional(z.coerce.number().check(z.int(), z.gte(1), z.lte(5000))),
    }),
    out: Storage,
  }),
  clearing: route('GET', '/api/admin/storage/clearing', { ...admins, out: Clearing }),
  /** Deletes what was in the answer to `clearing` and may still go. */
  clear: route('POST', '/api/admin/storage/clearing', {
    ...admins,
    in: z.object({ ids: z.array(z.string()).check(z.maxLength(10_000)) }),
    out: z.object({ bytes: z.number() }),
  }),
  /** From now. */
  keep: route('PATCH', '/api/admin/storage/:id', {
    ...admins,
    in: z.object({ keep: z.enum(['week', 'month', 'forever']) }),
  }),
  /** Out of everyone else's Library and playlists, and into the admin's own. */
  onlyMine: route('POST', '/api/admin/storage/:id/mine', admins),
  ways: route('GET', '/api/admin/storage/:id/smaller', { ...admins, out: Ways }),
  /** Puts a smaller one in its place, or with `both`, in the admin's Library beside it. It plays meanwhile. */
  shrink: route('POST', '/api/admin/storage/:id/smaller', {
    ...admins,
    in: z.object({ to: Smaller, both: z.boolean() }),
  }),
  /** The film stays as it is. */
  stopShrink: route('DELETE', '/api/admin/storage/:id/smaller', admins),
  /** Deletes Sang's copy. The film stays where it is, and plays from its own link. */
  remove: route('DELETE', '/api/admin/storage/:id', admins),
  /** The copy, and the film out of every Library. */
  removeFilm: route('DELETE', '/api/admin/storage/:id/film', admins),
};
