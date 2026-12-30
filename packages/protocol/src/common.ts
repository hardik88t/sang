import type { Said } from '@sang/words';
import * as z from 'zod/mini';

/** private: you, and for a room the people you add. unlisted: whoever has the link. public: listed for everyone here. */
export const Visibility = z.enum(['private', 'unlisted', 'public']);
export type Visibility = z.infer<typeof Visibility>;

export const Role = z.enum(['admin', 'user']);
export type Role = z.infer<typeof Role>;

export const USERNAME = /^[a-z0-9_.-]{2,24}$/;
/** As typed: a leading @ and capitals don't matter. */
export const Username = z.pipe(
  z.pipe(
    z.string(),
    z.transform((s) => s.trim().replace(/^@/, '').toLowerCase()),
  ),
  z
    .string()
    .check(z.regex(USERNAME, 'A username is 2 to 24 letters, numbers, dots, dashes or underscores' satisfies Said)),
);

/** A name someone types: spaces tidied, cut at `most`. */
export const typedName = (most: number, empty: Said) =>
  z.pipe(
    z.pipe(
      z.string(),
      z.transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, most)),
    ),
    z.string().check(z.minLength(1, empty)),
  );

export const Ok = z.object({ ok: z.literal(true) });
