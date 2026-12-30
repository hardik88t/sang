import type { Said } from '@sang/words';
import * as z from 'zod/mini';
import { pieceRoute, route } from './route.ts';

// Sound people bring to a film themselves, mostly another language. It plays in step with
// the film for whoever wants it, YouTube's too, and goes when its owner takes the video out of their Library.

/** The most one may be, in bytes. */
export const MOST_SOUND = 300e6;

export const Sound = z.object({
  id: z.string(),
  label: z.string(),
  bytes: z.number(),
  /** Who brought it, when that's someone else who shares the video with them. */
  by: z.nullable(z.string()),
});
export type Sound = z.infer<typeof Sound>;

export const sounds = {
  get: route('GET', '/api/videos/:key/sounds', {
    out: z.object({
      sounds: z.array(Sound),
      /** yes: they may add one. off: this Sang has nowhere to keep them. no: it isn't in their Library. */
      add: z.enum(['yes', 'no', 'off']),
    }),
  }),
  /** Makes place for a file. It then comes in pieces of `piece` bytes, in any order, until `done`. */
  add: route('POST', '/api/videos/:key/sounds', {
    in: z.object({
      /** The file's, which becomes what it's called. */
      name: z.string().check(z.maxLength(300)),
      size: z.int().check(z.gte(1, 'That file is empty' satisfies Said)),
    }),
    out: z.object({ id: z.string(), piece: z.number() }),
  }),
  /** `n` from 0. The first says what kind of file it is, and one that isn't sound is refused there. */
  piece: pieceRoute('PUT', '/api/sounds/:id/pieces/:n'),
  done: route('POST', '/api/sounds/:id/done'),
  /** Also one that is still coming. */
  remove: route('DELETE', '/api/sounds/:id'),
};
