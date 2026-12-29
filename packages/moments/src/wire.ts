// What the page and the room say to each other about the chat and the reactions.
import type { ReactionSize } from './emojis';
import type { FilmMarks } from './marks';

export interface Who { id: string; name: string }
export interface ChatReact { emoji: string; who: Who[] }

export interface ChatLine {
  id: string;
  /** Room time, ms. */
  at: number;
  text: string;
  /** The person who wrote it, by account. Not there: the room itself says it. */
  from?: Who;
  /** Made up by the page that sent it, to know its own line again. */
  cid?: string;
  /** Begins with a moment of this film, which is a link only while it's on. */
  film?: string;
  reacts?: ChatReact[];
}

export type MomentsToRoom =
  /** Sent again after a lost connection with the same `cid`, it is still one line. */
  | { t: 'chat.say'; cid: string; text: string }
  | { t: 'chat.react'; id: string; emoji: string }
  | { t: 'chat.typing' }
  /** `nonce`: the page has shown it already, and knows it by this when it comes back. */
  | { t: 'react.send'; emoji: string; size: ReactionSize; nonce: string };

export type MomentsToPage =
  | { t: 'chat.all'; lines: ChatLine[] }
  | { t: 'chat.line'; line: ChatLine }
  | { t: 'chat.reacts'; id: string; reacts: ChatReact[] }
  | { t: 'chat.typing'; from: Who }
  | { t: 'chat.off' }
  | { t: 'react.show'; emoji: string; size: ReactionSize; from: Who; nonce: string; film: string | null; at: number }
  | { t: 'react.marks'; marks: FilmMarks | null };
