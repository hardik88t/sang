// Who sits in a room's call, and whose mic or camera is off. The room's server runs
// this and is the only one to decide; it has no timers and sends nothing itself.
//
// Each function takes the call as it is and gives a Step: the call after it, and what
// to pass on. When `call` is another object than before, everyone gets the new
// `call.seats`, after everything in `send`.
import type { CallToPage, CallToServer, Device, Seat } from '../wire';

/** Plain data: the room keeps it where it survives the server going to sleep. */
export interface CallState { readonly count: number; readonly seats: readonly Seat[] }

export interface CallRules { on: boolean; max: number }

export interface Person { id: string; name: string }

export interface Step {
  call: CallState;
  /** A line for the chat. */
  say?: string;
  send?: { to: string; msg: CallToPage }[];
}

export const NO_CALL: CallState = { count: 0, seats: [] };

export const seatsMessage = (call: CallState, rules: CallRules): CallToPage =>
  ({ type: 'call.seats', seats: [...call.seats], max: rules.max });

const seatOf = (call: CallState, id: string) => call.seats.find((s) => s.id === id);
const without = (call: CallState, id: string): CallState => ({ ...call, seats: call.seats.filter((s) => s.id !== id) });
const change = (call: CallState, next: Seat): CallState => ({ ...call, seats: call.seats.map((s) => (s.id === next.id ? next : s)) });
const OFF_BY = { mic: 'micOffBy', cam: 'camOffBy' } as const;

/** A message from someone in the room. `nameOf` gives a person's name now. */
export function callMessage(call: CallState, me: Person, msg: CallToServer, rules: CallRules, nameOf: (id: string) => string): Step {
  const mine = seatOf(call, me.id);
  switch (msg.type) {
    case 'call.join': {
      if (!rules.on) return { call, send: [{ to: me.id, msg: { type: 'call.closed' } }] };
      if (mine) return { call: { ...call } };            // they missed the answer: everyone hears it again
      const n = call.seats.length;
      if (n >= rules.max) return { call, send: [{ to: me.id, msg: { type: 'call.full', max: rules.max } }] };
      const count = call.count + 1;
      return {
        call: { count, seats: [...call.seats, { id: me.id, n: count, mic: msg.mic, cam: msg.cam }] },
        say: n ? `${me.name} joined the call` : `${me.name} started a ${msg.video ? 'video ' : ''}call`,
      };
    }
    case 'call.leave':
      if (!mine) return { call };
      return { call: without(call, me.id), say: `${me.name} ${call.seats.length > 1 ? 'left' : 'ended'} the call` };
    case 'call.set': {
      if (!mine) return { call };
      const { [OFF_BY[msg.what]]: by, ...rest } = mine;
      // Turned off by someone else: only their own press ends that, not a message
      // sent before they heard of it.
      if (by && !msg.own) return { call };
      if (mine[msg.what] === msg.on && !by) return { call };
      return { call: change(call, { ...rest, [msg.what]: msg.on }) };
    }
    // Anyone in the call may turn off someone else's mic or camera, for everyone.
    // Nobody can turn another person's on.
    case 'call.off': {
      const theirs = seatOf(call, msg.id);
      if (!mine || !theirs || theirs === mine || !theirs[msg.what]) return { call };
      const them = nameOf(msg.id);
      return {
        call: change(call, { ...theirs, [msg.what]: false, [OFF_BY[msg.what]]: me.name }),
        say: msg.what === 'mic' ? `${me.name} muted ${them}` : `${me.name} turned off ${them}’s camera`,
        send: [{ to: msg.id, msg: { type: 'call.off', what: msg.what satisfies Device, by: me.name } }],
      };
    }
    // Only between two people who are both in the call.
    case 'call.signal':
      if (!mine || msg.to === me.id || !seatOf(call, msg.to)) return { call };
      return { call, send: [{ to: msg.to, msg: { type: 'call.signal', from: me.id, data: msg.data } }] };
  }
}

/** Their connection to the room broke, or is back. Their seat waits for them. */
export function callAway(call: CallState, id: string, away: boolean): Step {
  const seat = seatOf(call, id);
  if (!seat || Boolean(seat.away) === away) return { call };
  const { away: _, ...here } = seat;
  return { call: change(call, away ? { ...here, away: true } : here) };
}

/** They left the room. `say` is what to add to "X left". */
export function callLeft(call: CallState, id: string): Step {
  if (!seatOf(call, id)) return { call };
  return { call: without(call, id), say: call.seats.length > 1 ? ' (and the call)' : ', which ended the call' };
}

/** The room's rules changed. Turning calls off ends the one going on; a lower number sends nobody out. */
export function callRules(call: CallState, rules: CallRules): Step {
  return rules.on || !call.seats.length ? { call } : { call: { ...call, seats: [] } };
}
