import * as z from 'zod/mini';
import { VideoCard, VideoKey } from './library.ts';
import { route } from './route.ts';

/** Everything a player needs. */
export const PlayableFilm = z.object({
  key: z.string(),
  /** Whom it was opened for: `title`, `audio` and `at` are for them alone, also on a device that others use too. */
  who: z.string(),
  /** Changes when the file behind the key does. Together they name a film on the device. */
  version: z.string(),
  /** What they call it. */
  title: z.string(),
  /** What it's called for whoever gave it no other name. */
  called: z.string(),
  /** Seconds, when it's known. */
  length: z.nullable(z.number()),
  kind: z.enum(['file', 'hls', 'youtube']),
  /** Where the film is. For YouTube, the page of the video. */
  url: z.string(),
  /** YouTube's id of it. */
  youtube: z.nullable(z.string()),
  /** The address stops working then. Ask for another with `films.address`. */
  expires: z.nullable(z.number()),
  /** Bytes, when it's known. */
  size: z.nullable(z.number()),
  mime: z.nullable(z.string()),
  /** `check`: this browser may not play it as it is, so look inside first. */
  ready: z.enum(['as-is', 'check']),
  poster: z.nullable(z.string()),
  captions: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      language: z.nullable(z.string()),
      url: z.string(),
      forced: z.boolean(),
      chosen: z.boolean(),
    }),
  ),
  /** Sound that isn't in the film itself: `sounds.ts`. */
  audio: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      /** Three letters, as in a film's file. Null: its name doesn't say. */
      language: z.nullable(z.string()),
      url: z.string(),
    }),
  ),
  chapters: z.array(z.object({ at: z.number(), title: z.string() })),
  /** Where this person left it, in seconds. 0 when they watched it to the end. */
  at: z.number(),
});
export type PlayableFilm = z.infer<typeof PlayableFilm>;

export const films = {
  /** What a queue or a list of keys shows. Those this person may not see are left out. */
  cards: route('GET', '/api/films', {
    in: z.object({
      /** Up to 100, with commas between. */
      keys: z.string().check(z.minLength(1), z.maxLength(1700)),
      /** The room they're on or next in. */
      room: z.optional(z.string()),
    }),
    out: z.object({ videos: z.array(VideoCard) }),
  }),
  /**
   * Answers at once from what Sang knows. When the player then can't open it, ask with `again`: the film's
   * site is asked too, and the answer is a fresh film or an error that says in words what's wrong.
   */
  open: route('POST', '/api/films/:key/open', {
    limit: 'lookup',
    in: z.object({
      /** The room it's on or next in: that's enough to see it there. */
      room: z.optional(z.string()),
      again: z.optional(z.boolean()),
    }),
    out: PlayableFilm,
  }),
  /**
   * Where someone watching by themselves is: every 10 seconds, on a pause and when the page goes away. A page
   * that is closing sends it with `navigator.sendBeacon` and a Blob of type application/json. In a room the
   * room does this for everyone.
   */
  progress: route('POST', '/api/progress', {
    in: z.object({
      key: VideoKey,
      /** Seconds in. */
      at: z.number().check(z.gte(0)),
      /** Seconds, when it's known. */
      length: z.optional(z.nullable(z.number().check(z.gt(0)))),
      /** When that was, for one that was kept while offline. An older one never replaces a newer one. */
      when: z.optional(z.number()),
    }),
  }),
  /** The places you marked in a film, in seconds. Only you see them. */
  marks: route('GET', '/api/films/:key/marks', { out: z.object({ marks: z.array(z.number()) }) }),
  /** Marks a place in it, or takes the mark away. */
  mark: route('PUT', '/api/films/:key/marks', {
    in: z.object({
      at: z.number().check(z.gte(0), z.lte(1_000_000)),
      on: z.boolean(),
      /** The room it's on in: that's enough to see it there. */
      room: z.optional(z.string()),
    }),
    out: z.object({ marks: z.array(z.number()) }),
  }),
  /** A new address for the same file. `gone` when the file has changed. */
  address: route('POST', '/api/films/:key/address', {
    limit: 'lookup',
    in: z.object({
      version: z.string(),
      room: z.optional(z.string()),
      /** For a TV. It fetches the film by itself, and what only opens on Sang's pages then comes through Sang. */
      tv: z.optional(z.boolean()),
    }),
    out: z.object({ url: z.string(), expires: z.nullable(z.number()) }),
  }),
};
