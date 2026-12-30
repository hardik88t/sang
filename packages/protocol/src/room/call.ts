import * as z from 'zod/mini';
import type { Accepts, MessageOf } from './envelope.ts';

// Types start with `call.`.
//
// The room decides who has a seat in the call and whose mic or camera is off. Sound and pictures go
// straight between the devices, and `call.signal` only sets that up.
//
// Two devices that can't reach each other hear each other through the room (`call.through`), as bytes and
// without pictures. A piece of voice to the room: its number (2 bytes, counting up and around), then Opus.
// From the room: the speaker's seat number (4 bytes) before that. Big-endian.

export const CallDevice = z.enum(['mic', 'cam']);
export type CallDevice = z.infer<typeof CallDevice>;

const MemberId = z.string().check(z.minLength(1), z.maxLength(64));
const Count = z.int().check(z.gte(0));

export const IceCandidate = z.object({
  candidate: z.optional(z.string().check(z.maxLength(1_000))),
  sdpMid: z.nullish(z.string().check(z.maxLength(32))),
  sdpMLineIndex: z.nullish(z.int()),
  usernameFragment: z.nullish(z.string().check(z.maxLength(256))),
});
export type IceCandidate = z.infer<typeof IceCandidate>;

/**
 * From one device in a call to another, passed on as it is. Of each pair one side, the caller, makes every
 * offer. `gen` numbers the pair's connections and `turn` the offers, so anything late can be told from
 * what's current.
 */
export const Signal = z.discriminatedUnion('k', [
  z.object({
    k: z.literal('sdp'),
    gen: Count,
    turn: Count,
    sdp: z.object({ type: z.enum(['offer', 'answer']), sdp: z.string().check(z.maxLength(32_000)) }),
  }),
  z.object({ k: z.literal('ice'), gen: Count, list: z.array(IceCandidate).check(z.maxLength(64)) }),
  /** The side that answers asks for a new offer; `fresh`: on a new connection. */
  z.object({ k: z.literal('again'), gen: Count, fresh: z.boolean() }),
  /** How many pictures a second the sender can use from the other: null for all, 0 for none. `vp9`: in that kind, if
      they can make it. */
  z.object({
    k: z.literal('want'),
    fps: z.nullable(z.int().check(z.gte(0), z.lte(30))),
    vp9: z.optional(z.boolean()),
  }),
]);
export type Signal = z.infer<typeof Signal>;

export const callAccepts = {
  /** `video`: they come in with their camera, though it may still be opening. */
  'call.join': z.object({ mic: z.boolean(), cam: z.boolean(), video: z.boolean() }),
  /** Their own mic or camera is now on or off. `own`: by their own press, which also ends it being off by someone else. */
  'call.set': z.object({ what: CallDevice, on: z.boolean(), own: z.optional(z.literal(true)) }),
  'call.leave': z.object({}),
  /** Turns someone else's mic or camera off, for everyone. */
  'call.off': z.object({ id: MemberId, what: CallDevice }),
  'call.signal': z.object({ to: MemberId, data: Signal }),
  /** All of the others that this device wants to hear through the room, because it can't reach them itself. */
  'call.through': z.object({ ids: z.array(MemberId).check(z.maxLength(20)) }),
} satisfies Accepts;
export type CallIn = MessageOf<typeof callAccepts>;

/** One person in the call, as everyone in the room sees them. */
export interface CallSeat {
  /** Theirs among the room's people. */
  id: string;
  /** Counts up with every join in the room: a rejoin is a new seat, and the circles stand in this order. */
  n: number;
  mic: boolean;
  cam: boolean;
  /** Someone else turned it off. Only its owner turns it back on. */
  micOffBy?: string;
  camOffBy?: string;
  /** Their connection to the room is lost, and the seat is held for them. */
  away?: true;
  /** Whom they hear through the room. */
  through?: string[];
}

export type CallOut =
  | { t: 'call.seats'; seats: CallSeat[] }
  /** Only to the person it happened to, before the new seats. */
  | { t: 'call.off'; what: CallDevice; by: string }
  /** Not let in: no seat is free. */
  | { t: 'call.full'; max: number }
  /** Not let in: calls are off here. */
  | { t: 'call.closed' }
  | { t: 'call.signal'; from: string; data: Signal };
