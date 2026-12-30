import type { CallDevice, CallIn, CallOut, CallSeat } from '@sang/protocol/room';
import type { Said } from '@sang/words';

// Who sits in the call, and whose mic or camera is off.
//
// Each function takes the call as it is and gives a Step: the call after it, and what to pass on. When
// `call` is another object than before, everyone gets the new seats, after everything in `send`.

export interface CallState {
  /** How often anyone joined: the next seat's number. */
  readonly count: number;
  readonly seats: readonly CallSeat[];
}

export interface CallRules {
  on: boolean;
  max: number;
}

export interface Person {
  id: string;
  name: string;
}

export interface Step {
  call: CallState;
  /** A line for the chat. */
  say?: Said;
  send?: { to: string; message: CallOut }[];
}

export const NO_CALL: CallState = { count: 0, seats: [] };

const seatOf = (call: CallState, id: string) => call.seats.find((s) => s.id === id);
const without = (call: CallState, id: string): CallState => ({ ...call, seats: call.seats.filter((s) => s.id !== id) });
const change = (call: CallState, next: CallSeat): CallState => ({
  ...call,
  seats: call.seats.map((s) => (s.id === next.id ? next : s)),
});
const OFF_BY = { mic: 'micOffBy', cam: 'camOffBy' } as const satisfies Record<CallDevice, keyof CallSeat>;

/** A message from someone in the room. `nameOf` gives a member's name. */
export function callMessage(
  call: CallState,
  me: Person,
  message: CallIn,
  rules: CallRules,
  nameOf: (id: string) => string,
): Step {
  const mine = seatOf(call, me.id);
  if (message.t === 'call.join') return join(call, me, message, rules);
  if (!mine) return { call };
  switch (message.t) {
    case 'call.leave':
      return { call: without(call, me.id), say: `${me.name} ${call.seats.length > 1 ? 'left' : 'ended'} the call` };
    case 'call.set': {
      const { what, on, own } = message;
      const { [OFF_BY[what]]: by, ...rest } = mine;
      // Turned off by someone else: only their own press ends that, not a message sent before they heard of it.
      if (by && !own) return { call };
      if (mine[what] === on && !by) return { call };
      return { call: change(call, { ...rest, [what]: on }) };
    }
    // Anyone in the call may turn off someone else's mic or camera, for everyone. Nobody can turn another person's on.
    case 'call.off': {
      const { id, what } = message;
      const theirs = seatOf(call, id);
      if (!theirs || theirs === mine || !theirs[what]) return { call };
      const them = nameOf(id);
      return {
        call: change(call, { ...theirs, [what]: false, [OFF_BY[what]]: me.name }),
        say: what === 'mic' ? `${me.name} muted ${them}` : `${me.name} turned off ${them}’s camera`,
        send: [{ to: id, message: { t: 'call.off', what, by: me.name } }],
      };
    }
    // Only between two people who are both in the call.
    case 'call.signal': {
      const { to, data } = message;
      if (to === me.id || !seatOf(call, to)) return { call };
      return { call, send: [{ to, message: { t: 'call.signal', from: me.id, data } }] };
    }
    case 'call.through': {
      const { through: had = [], ...rest } = mine;
      const through = [...new Set(message.ids)].filter((id) => id !== me.id && seatOf(call, id));
      if (through.length === had.length && through.every((id) => had.includes(id))) return { call };
      return { call: change(call, through.length ? { ...rest, through } : rest) };
    }
  }
}

function join(call: CallState, me: Person, wants: Extract<CallIn, { t: 'call.join' }>, rules: CallRules): Step {
  const no = (message: CallOut): Step => ({ call, send: [{ to: me.id, message }] });
  if (!rules.on) return no({ t: 'call.closed' });
  // They missed the answer: everyone hears it again.
  if (seatOf(call, me.id)) return { call: { ...call } };
  if (call.seats.length >= rules.max) return no({ t: 'call.full', max: rules.max });
  const n = call.count + 1;
  return {
    call: { count: n, seats: [...call.seats, { id: me.id, n, mic: wants.mic, cam: wants.cam }] },
    say: call.seats.length ? `${me.name} joined the call` : `${me.name} started a ${wants.video ? 'video ' : ''}call`,
  };
}

const VOICE_MOST = 500;

/** A piece of someone's voice, for those who hear them through the room: whom it goes to, and what. */
export function voiceThrough(call: CallState, from: string, bytes: Uint8Array): { to: string[]; bytes: Uint8Array } {
  const speaker = seatOf(call, from);
  const to = call.seats.filter((seat) => seat.through?.includes(from)).map((seat) => seat.id);
  if (!speaker?.mic || !to.length || bytes.length > VOICE_MOST) return { to: [], bytes };
  const marked = new Uint8Array(4 + bytes.length);
  new DataView(marked.buffer).setUint32(0, speaker.n);
  marked.set(bytes, 4);
  return { to, bytes: marked };
}

/** Their connection to the room broke, or is back. Their seat waits for them. */
export function callAway(call: CallState, id: string, away: boolean): CallState {
  const seat = seatOf(call, id);
  if (!seat || Boolean(seat.away) === away) return call;
  const { away: _, ...here } = seat;
  return change(call, away ? { ...here, away: true } : here);
}

/** They left the room. The room's line about it says so (`endsWith`). */
export const callLeft = (call: CallState, id: string): CallState => (seatOf(call, id) ? without(call, id) : call);

/** What becomes of the call when this member goes: they left it, that ended it, or they weren't in it. */
export function endsWith(call: CallState, id: string): 'left' | 'ended' | null {
  if (!seatOf(call, id)) return null;
  return call.seats.length > 1 ? 'left' : 'ended';
}

/** The room's rules changed. Turning calls off ends the one going on; a lower number sends nobody out. */
export const callRules = (call: CallState, rules: CallRules): CallState =>
  rules.on || !call.seats.length ? call : { ...call, seats: [] };
