import * as z from 'zod/mini';
import { Emoji, Key, type Who } from './chat.ts';
import type { Accepts, MessageOf } from './envelope.ts';

// Owner: the calls and room experience thread. Types start with `react.`.

/** 2 and 3 are held down before they're sent: a big one, and a huge one. */
export const ReactionSize = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type ReactionSize = z.infer<typeof ReactionSize>;

export const reactAccepts = {
  /** The page has shown it already, and knows it by its `key` when it comes back. */
  'react.send': z.object({ emoji: Emoji, size: ReactionSize, key: Key }),
} satisfies Accepts;
export type ReactIn = MessageOf<typeof reactAccepts>;

/** The reactions a film got in this room, by place. */
export type Mark = readonly [second: number, emoji: string, count: number];
export interface FilmMarks {
  readonly film: string;
  readonly list: readonly Mark[];
}

export type ReactOut =
  | {
      t: 'react.show';
      emoji: string;
      size: ReactionSize;
      from: Who;
      key: string;
      /** What was on, and the second it was at. */
      film: string | null;
      at: number;
    }
  | { t: 'react.marks'; marks: FilmMarks | null };
