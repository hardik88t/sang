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
  | { t: 'room.no'; code: RoomNo; text: string };

/** Something asked for that didn't happen. */
export type RoomNo = 'bad_message' | 'off' | 'full' | 'gone' | 'not_now';

/** Why a room closed a connection. The page decides by the code whether to try again. */
export const CLOSE = {
  /** The page's own: leaving on purpose. */
  left: 4000,
  /** The same person came in on a newer connection. */
  replaced: 4001,
  removed: 4003,
  tooMuch: 4008,
  signedOut: 4401,
  gone: 4404,
  full: 4429,
  /** No answer for a while. */
  silent: 4408,
} as const;
/** After these there is no point in trying again by itself. */
export const FINAL_CLOSES: readonly number[] = [
  CLOSE.left,
  CLOSE.replaced,
  CLOSE.removed,
  CLOSE.signedOut,
  CLOSE.gone,
  CLOSE.full,
];

/** The page says it this often, and the platform answers without waking the room. */
export const PING = 'ping';
export const PONG = 'pong';
export const PING_MS = 5_000;
/** Nothing heard for this long: the connection is dead, whatever the browser says. */
export const SILENT_MS = 12_000;
export const HIDDEN_SILENT_MS = 80_000;
/** A person whose connection broke keeps their place this long. */
export const HOLD_MS = 30_000;
/** One whose page went away (closed, or loading again) is waited for less. */
export const RELOAD_HOLD_MS = 8_000;
