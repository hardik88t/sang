import * as z from 'zod/mini';
import type { Accepts, MessageOf } from './envelope.ts';
import { CHAT_TEXT_MOST } from './numbers.ts';

// Owner: the calls and room experience thread. Types start with `chat.`.

/** Made up by the page that sends something, to know its own again when it comes back. */
export const Key = z.string().check(z.minLength(1), z.maxLength(40));
/** One emoji. Whether it is one, the part looks at itself. */
export const Emoji = z.string().check(z.minLength(1), z.maxLength(32));

export const chatAccepts = {
  /** Send it with `deliver`: a line must arrive, once. */
  'chat.say': z.object({ key: Key, text: z.string().check(z.maxLength(CHAT_TEXT_MOST)) }),
  'chat.react': z.object({ id: z.string().check(z.maxLength(20)), emoji: Emoji }),
  'chat.typing': z.object({}),
} satisfies Accepts;
export type ChatIn = MessageOf<typeof chatAccepts>;

/** A person, on whichever of their devices. */
export interface Who {
  account: string;
  name: string;
}

export interface ChatReact {
  emoji: string;
  who: Who[];
}

export interface ChatLine {
  id: string;
  /** The room's clock, ms. */
  at: number;
  text: string;
  /** Not there: the room itself says it. */
  from?: Who;
  key?: string;
  /** It begins with a moment of this film, which is a link only while that is on. */
  film?: string;
  reacts?: ChatReact[];
  /** All it says is that someone came in or left, so a page can put many of these in one line. */
  moved?: { name: string; in: boolean };
}

export type ChatOut =
  | { t: 'chat.all'; lines: ChatLine[] }
  | { t: 'chat.line'; line: ChatLine }
  | { t: 'chat.reacts'; id: string; reacts: ChatReact[] }
  | { t: 'chat.typing'; from: Who };
