import * as z from 'zod/mini';
import { route } from './route.ts';

// Owner: the storage thread. Films Sang keeps itself, so they play when their link doesn't.

/** What is being done to a film now. */
export const FilmWork = z.object({
  /** queued: it waits for its turn. waiting: something was busy, and it's tried again by itself. */
  state: z.enum(['queued', 'running', 'waiting']),
  doing: z.enum(['copy', 'convert', 'shrink']),
  pct: z.number(),
  /** Its place in line, from 1. */
  place: z.nullable(z.number()),
});
export type FilmWork = z.infer<typeof FilmWork>;

export const KeptFilm = z.object({
  /**
   * off: this Sang keeps no films. never: it can't keep this one, and `why` says so. none: nobody asked for it.
   * coming: it isn't there yet. ready: with a `why`, that's why it's there only as it came, which not every device
   * plays. part: its link stopped, and `why` says how. failed: `why` says what happened.
   */
  state: z.enum(['off', 'never', 'none', 'coming', 'ready', 'part', 'failed']),
  why: z.nullable(z.string()),
  /** What it takes. */
  bytes: z.nullable(z.number()),
  /** Of one whose link stopped: how much came, 0 to 100, and up to which second that plays when the link doesn't. */
  half: z.nullable(z.object({ pct: z.number(), until: z.number() })),
  /** When it's deleted by itself; null: it stays. */
  goesAt: z.nullable(z.number()),
  /** Theirs to stop and to delete. */
  mine: z.boolean(),
  work: z.nullable(FilmWork),
});
export type KeptFilm = z.infer<typeof KeptFilm>;

/** The room the film is on or next in: that's enough to see it there. */
const room = z.optional(z.string());

export const kept = {
  get: route('GET', '/api/films/:key/kept', { in: z.object({ room }), out: KeptFilm }),
  /** Asks Sang to keep it. Asked twice, or after somebody else, it's the same film. */
  keep: route('POST', '/api/films/:key/kept', { limit: 'lookup', in: z.object({ room }), out: KeptFilm }),
  /** The same for every film of a playlist, in order, until there's no more room. */
  keepAll: route('POST', '/api/playlists/:id/kept', {
    limit: 'lookup',
    /** How many of them Sang has or gets now, how many not, and why the first of those. */
    out: z.object({ kept: z.number(), left: z.number(), why: z.nullable(z.string()) }),
  }),
  /** Stops it, or deletes it. The video stays where it is, and plays from its own link again. */
  remove: route('DELETE', '/api/films/:key/kept', { in: z.object({ room }), out: KeptFilm }),
};
