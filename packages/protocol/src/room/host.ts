import type { Said } from '@sang/words';
import * as z from 'zod/mini';
import type { RoomRules } from '../http/rooms.ts';
import type { MessageOf } from './envelope.ts';

// The room itself: who is here, its rules, its name. Everything else belongs to a part.

export const roomAccepts = {
  /** The first message on a socket. `resume`: the secret from the last `welcome`, to go on as the same person. */
  hello: z.object({
    resume: z.optional(z.string().check(z.maxLength(64))),
    /** Plays no film: chats, reacts and calls from beside the one that does. */
    companion: z.optional(z.boolean()),
    /** "Chrome on Android": shown when one person is here twice. */
    device: z.optional(z.string().check(z.maxLength(40))),
  }),
  'room.companion': z.object({ on: z.boolean() }),
  /** The page went out of sight: a browser then lets it speak only about once a minute. */
  'room.hidden': z.object({ on: z.boolean() }),
};
export type RoomHostIn = MessageOf<typeof roomAccepts>;

export interface Person {
  /** Stays the same for the visit, also when the connection breaks and comes back. */
  id: string;
  account: string;
  name: string;
  device: string;
  companion: boolean;
  /** Their connection broke, and their place is held for them. */
  away: boolean;
}

export interface RoomInfo {
  id: string;
  name: string;
  rules: RoomRules;
}

export type RoomHostOut =
  | {
      t: 'welcome';
      /** You, among `people`. */
      id: string;
      /** Keep it to yourself: whoever says it in `hello` goes on as you. */
      resume: string;
      room: RoomInfo;
      people: Person[];
      /** The room's clock, ms. */
      now: number;
    }
  | { t: 'room.people'; people: Person[] }
  | { t: 'room.info'; room: RoomInfo }
  | { t: 'room.ack'; cid: string }
  | { t: 'room.no'; code: RoomNo; text: Said };

/** Something asked for that didn't happen. */
export type RoomNo = 'bad_message' | 'off' | 'full' | 'gone' | 'not_now';
