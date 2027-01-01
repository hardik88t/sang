import * as z from 'zod/mini';
import type { Accepts, MessageOf } from './envelope.ts';
import { Count } from './playback.ts';

// Types start with `doing.`.

/** How the film goes on one device, for the others to see. What it doesn't know, or is as it should be, isn't there. */
export const Doing = z.object({
  /** The film that `pct` and `slow` are about, as `turn` of the playback. */
  turn: Count,
  /** How much of it has been saved there. */
  pct: z.optional(z.int().check(z.gte(0), z.lte(100))),
  /** It stands still to load, or it plays behind the room. */
  slow: z.optional(z.enum(['load', 'behind'])),
  /** Its internet is too slow for this film, or for the room. */
  weak: z.optional(z.literal(true)),
  /** Sang is out of their sight: another app, another tab, a locked phone. Not the small window. */
  out: z.optional(z.literal(true)),
});
export type Doing = z.infer<typeof Doing>;

export const doingAccepts = {
  /** Said when it changes, and seldom. */
  'doing.mine': z.object({ doing: Doing }),
} satisfies Accepts;
export type DoingIn = MessageOf<typeof doingAccepts>;

/** All that was said, by member. Those that said nothing, or play no film, aren't in it. */
export type Doings = Readonly<Record<string, Doing>>;
export type DoingOut = { t: 'doing.all'; of: Doings };
