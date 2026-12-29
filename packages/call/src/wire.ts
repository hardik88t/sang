// What the page and the server say to each other about a call. The server decides
// who has a seat and whose mic or camera is off; sound and pictures go straight
// between the devices, and these messages only set that up.

/** One person in the call, as everyone in the room sees them. */
export interface Seat {
  id: string;
  /** Counts up with every join in the room: a rejoin is a new seat, and circles stand in this order. */
  n: number;
  mic: boolean;
  cam: boolean;
  /** Someone else turned it off. Only its owner turns it back on. */
  micOffBy?: string;
  camOffBy?: string;
  /** Their connection to the room is lost, and the seat is held for them. */
  away?: true;
}

export type Device = 'mic' | 'cam';

/**
 * From one device in a call to another, passed on as it is. Of each pair one side,
 * the caller, makes every offer. `gen` numbers the pair's connections and `turn` the
 * offers, so anything late can be told from what's current.
 */
export type Signal =
  | { k: 'sdp'; gen: number; turn: number; sdp: { type: 'offer' | 'answer'; sdp: string } }
  | { k: 'ice'; gen: number; list: IceCandidate[] }
  /** The side that answers asks for a new offer; `fresh`: on a new connection. */
  | { k: 'again'; gen: number; fresh: boolean }
  /** How many pictures a second the sender can use from the other: null for all, 0 for none. */
  | { k: 'want'; fps: number | null };

export interface IceCandidate {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type CallToServer =
  /** `video`: they come in with their camera, though it may still be opening. */
  | { type: 'call.join'; mic: boolean; cam: boolean; video: boolean }
  /** Their own mic or camera is now on or off. `own`: by their own press, which also ends it being off by someone else. */
  | { type: 'call.set'; what: Device; on: boolean; own?: true }
  | { type: 'call.leave' }
  /** Turn someone else's mic or camera off, for everyone. */
  | { type: 'call.off'; id: string; what: Device }
  | { type: 'call.signal'; to: string; data: Signal };

export type CallToPage =
  | { type: 'call.seats'; seats: Seat[]; max: number }
  /** Only to the person it happened to. */
  | { type: 'call.off'; what: Device; by: string }
  /** Not let in: no seat is free, or calls are off here. */
  | { type: 'call.full'; max: number }
  | { type: 'call.closed' }
  | { type: 'call.signal'; from: string; data: Signal };
