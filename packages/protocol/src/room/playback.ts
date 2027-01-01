import type { Said } from '@sang/words';
import * as z from 'zod/mini';
import type { Accepts, MessageOf } from './envelope.ts';
import { SPEEDS } from './numbers.ts';

// Types start with `pb.`.
// Every time is the room's own clock, in ms, unless it says otherwise. Places in a film are in seconds.

export const Secs = z.number().check(z.gte(0), z.lte(1_000_000));
export const Count = z.int().check(z.gte(0));
export const MemberId = z.string().check(z.minLength(1), z.maxLength(64));

/** Why a device isn't ready: loading, waiting for a tap, making its own copy, or unable to play this film. */
export const NotReady = z.enum(['load', 'tap', 'prepare', 'no']);
export type NotReady = z.infer<typeof NotReady>;

export const PlayCommand = z.discriminatedUnion('do', [
  z.object({ do: z.literal('play'), from: z.optional(Secs) }),
  z.object({ do: z.literal('pause') }),
  z.object({ do: z.literal('seek'), to: Secs }),
  z.object({ do: z.literal('rate'), rate: z.literal(SPEEDS) }),
  /** Twice as fast while a finger is held down. */
  z.object({ do: z.literal('boost'), on: z.boolean() }),
  /** "Hold on": the film stands still until someone releases it. */
  z.object({ do: z.literal('hold') }),
  z.object({ do: z.literal('release') }),
  /** Go on without those the room waits for. */
  z.object({ do: z.literal('force') }),
  /** Back after being cut off: this device got here by itself. It counts when nobody else is watching. */
  z.object({ do: z.literal('back'), to: Secs }),
]);
export type PlayCommand = z.infer<typeof PlayCommand>;

/** What the one sharing a film and one who watches it say to each other, by way of the room. */
export const PeerWord = z.discriminatedUnion('k', [
  z.object({ k: z.literal('want') }),
  z.object({ k: z.literal('bye') }),
  z.object({ k: z.literal('sdp'), type: z.enum(['offer', 'answer']), sdp: z.string().check(z.maxLength(32_000)) }),
  z.object({
    k: z.literal('ice'),
    candidate: z.string().check(z.maxLength(2_000)),
    sdpMid: z.nullable(z.string().check(z.maxLength(64))),
    sdpMLineIndex: z.nullable(Count),
  }),
]);
export type PeerWord = z.infer<typeof PeerWord>;

/** How the film goes on one device, for the others to see. What it doesn't know, or is as it should be, isn't there. */
export const Doing = z.object({
  /** How much of the film has been saved on it. */
  pct: z.optional(z.int().check(z.gte(0), z.lte(100))),
  /** It stands still to load, or it plays behind the room. */
  slow: z.optional(z.enum(['load', 'behind'])),
  /** Its internet is too slow for this film, or for the room. */
  weak: z.optional(z.literal(true)),
  /** Sang is out of their sight: another app, another tab, a locked phone. Not the small window. */
  out: z.optional(z.literal(true)),
});
export type Doing = z.infer<typeof Doing>;

export const playbackAccepts = {
  /** A button. `turn`: the film it was pressed for. `when`: the moment it was pressed. Answered with `pb.ack`. */
  'pb.cmd': z.object({ id: Count, turn: Count, when: z.number(), cmd: PlayCommand }),
  'pb.ready': z.object({
    cue: Count,
    ready: z.boolean(),
    why: z.optional(NotReady),
    pct: z.optional(z.number().check(z.gte(0), z.lte(100))),
    /** How late the room's words got here just now, in ms: behind the film that was fetched. */
    away: z.optional(z.number().check(z.gte(0))),
  }),
  /** From "play" until its picture moves, in ms. A start is said that much sooner. */
  'pb.starts': z.object({ ms: z.number().check(z.gte(0)) }),
  /** This device reached the film's end. */
  'pb.ended': z.object({ turn: Count }),
  /** Its player knows how long the film is. */
  'pb.length': z.object({ turn: Count, secs: Secs.check(z.gt(0)) }),
  /** Said when it changes, and seldom. `turn`: the film that `pct` and `slow` are about. */
  'pb.doing': z.object({ turn: Count, doing: Doing }),
  /** Sets up the direct way between who shares a film and who watches it. */
  'pb.peer': z.object({ to: MemberId, data: PeerWord }),
  /** What time is it in the room? `a`: this device's clock. `rtt`: how long the last answer took. */
  'pb.time': z.object({ a: z.number(), rtt: z.optional(z.number().check(z.gte(0))) }),
} satisfies Accepts;
export type PlaybackIn = MessageOf<typeof playbackAccepts>;

/** The film on in a room. Its address isn't here: each viewer gets their own. */
export interface Film {
  key: string;
  title: string;
  /** shared: it comes straight from `host`'s device. */
  kind: 'film' | 'youtube' | 'shared';
  /** Changes when the file behind the key does. */
  version?: string;
  length?: number;
  thumb?: string;
  /** A copy that stopped partway: there is nothing after this second. */
  until?: number;
  host?: string;
}

/** Where the film is: `pos` at `at`, moving at `rate` while `running`. `at` can be a moment ahead. */
export interface Timeline {
  pos: number;
  at: number;
  rate: number;
  running: boolean;
}

export interface Someone {
  id: string;
  name: string;
}
export interface Waiting extends Someone {
  why: NotReady;
  pct?: number;
}

export interface PlaybackState extends Timeline {
  /** Goes up with every change. */
  rev: number;
  /** Goes up with every film. What is said about an older one is ignored. */
  turn: number;
  /** Goes up with every film and every jump: each device says when it is ready for it. */
  cue: number;
  /** Someone pressed play. The film moves once `running` is true too. */
  playing: boolean;
  /** It reached its end and nothing came after. */
  over: boolean;
  waiting: Waiting[];
  /** Their device can't play this film. Nobody waits for them. */
  unable: Someone[];
  hold: Someone | null;
  boost: Someone | null;
  /** The room stopped because this person's connection was lost. */
  pausedFor: string | null;
  length: number | null;
  opening: { title: string; by: string } | null;
}

export type PlaybackOut =
  | ({ t: 'pb.state'; now: number } & PlaybackState)
  | { t: 'pb.film'; turn: number; film: Film | null }
  /** The answer to `pb.cmd` and `q.cmd`. `no`: it didn't happen, and why. */
  | { t: 'pb.ack'; id: number; no?: Said | '' }
  /** How it goes on each device that plays the film, by member. Those that said nothing aren't in it. */
  | { t: 'pb.doing'; of: Readonly<Record<string, Doing>> }
  | { t: 'pb.peer'; from: string; data: PeerWord }
  /** `b`: the room's clock when it answered. */
  | { t: 'pb.time'; a: number; b: number };
