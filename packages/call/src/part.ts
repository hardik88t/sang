import { type CallIn, type CallOut, callAccepts } from '@sang/protocol/room';
import type { MakePart, RoomContext, RoomPart } from '@sang/room';
import {
  type CallRules,
  type CallState,
  callAway,
  callLeft,
  callMessage,
  callRules,
  endsWith,
  NO_CALL,
  type Step,
  voiceThrough,
} from './seats.ts';

/** What other parts may ask of the call. */
export interface CallPart {
  /** What becomes of the call when this member leaves the room. Ask before the call hears of it. */
  endsWith(member: string): 'left' | 'ended' | null;
}

/** The room's call: who sits in it. The sound and the pictures go between the devices. */
export const makeCall: MakePart = (ctx) => {
  let call = NO_CALL;
  const rules = (): CallRules => ({ on: ctx.rules.calls, max: ctx.rules.callMax });
  const seats = (): CallOut => ({ t: 'call.seats', seats: [...call.seats] });

  const become = (next: CallState) => {
    if (next === call) return;
    call = next;
    ctx.changed();
    ctx.send('all', seats());
  };
  const take = ({ call: next, say, send = [] }: Step) => {
    for (const { to, message } of send) ctx.send(to, message);
    become(next);
    if (say) ctx.say(say);
  };

  const part: RoomPart<CallState, CallIn> & CallPart = {
    name: 'call',
    accepts: callAccepts,
    restore: (saved) => {
      call = saved ?? NO_CALL;
    },
    snapshot: () => call,
    greet: () => [seats()],
    message: (member, message) => take(callMessage(call, member, message, rules(), (id) => nameIn(ctx, id))),
    bytes(member, bytes) {
      const voice = voiceThrough(call, member.id, bytes);
      for (const id of voice.to) ctx.sendBytes(id, voice.bytes);
    },
    away: (member) => become(callAway(call, member.id, true)),
    back: (member) => become(callAway(call, member.id, false)),
    leave: (member) => become(callLeft(call, member.id)),
    rules: () => become(callRules(call, rules())),
    endsWith: (member) => endsWith(call, member),
  };
  return part;
};

const nameIn = (ctx: RoomContext, id: string) => ctx.member(id)?.name ?? 'Someone';
