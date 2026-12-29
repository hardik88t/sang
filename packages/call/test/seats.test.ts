import type { CallIn } from '@sang/protocol/room';
import { describe, expect, it } from 'vitest';
import {
  type CallState,
  callAway,
  callLeft,
  callMessage,
  callRules,
  endsWith,
  NO_CALL,
  type Step,
} from '../src/seats.ts';

const names: Record<string, string> = { a: 'Asha', b: 'Ben', c: 'Cy' };
const nameOf = (id: string) => names[id] ?? '?';
const rules = { on: true, max: 2 };
const say = (call: CallState, id: string, message: CallIn, r = rules): Step =>
  callMessage(call, { id, name: nameOf(id) }, message, r, nameOf);
const join: CallIn = { t: 'call.join', mic: true, cam: false, video: false };
const both = () => say(say(NO_CALL, 'a', join).call, 'b', join).call;

describe('seats', () => {
  it('the first starts it, the next joins, and they sit in that order', () => {
    const first = say(NO_CALL, 'a', join);
    expect(first.say).toBe('Asha started a call');
    const second = say(first.call, 'b', join);
    expect(second.say).toBe('Ben joined the call');
    expect(second.call.seats).toEqual([
      { id: 'a', n: 1, mic: true, cam: false },
      { id: 'b', n: 2, mic: true, cam: false },
    ]);
  });

  it('says it is a video call though the camera is still opening', () => {
    expect(say(NO_CALL, 'a', { ...join, video: true }).say).toBe('Asha started a video call');
  });

  it('is full at its number, and nobody is sent out when that gets lower [Q-124]', () => {
    const full = say(both(), 'c', join);
    expect([full.send, full.say]).toEqual([[{ to: 'c', message: { t: 'call.full', max: 2 } }], undefined]);
    const call = both();
    expect(callRules(call, { on: true, max: 1 })).toBe(call);
  });

  it('calls turned off: nobody gets in, and the one going on ends', () => {
    const off = { on: false, max: 2 };
    expect(say(NO_CALL, 'a', join, off).send).toEqual([{ to: 'a', message: { t: 'call.closed' } }]);
    expect(callRules(both(), off).seats).toEqual([]);
    expect(callRules(NO_CALL, off)).toBe(NO_CALL);
  });

  it('asking again for a seat you have gives the same one, said to everyone again', () => {
    const call = both();
    const again = say(call, 'a', join);
    expect(again.call).not.toBe(call);
    expect(again).toEqual({ call });
  });

  it('a rejoin is a new seat', () => {
    const left = say(both(), 'a', { t: 'call.leave' });
    expect(left.say).toBe('Asha left the call');
    expect(say(left.call, 'a', join).call.seats.map((s) => [s.id, s.n])).toEqual([
      ['b', 2],
      ['a', 3],
    ]);
    expect(say(left.call, 'b', { t: 'call.leave' }).say).toBe('Ben ended the call');
  });

  it('turning someone off holds until their own press [Q-100, Q-101]', () => {
    const step = say(both(), 'a', { t: 'call.off', id: 'b', what: 'mic' });
    expect(step.say).toBe('Asha muted Ben');
    expect(step.send).toEqual([{ to: 'b', message: { t: 'call.off', what: 'mic', by: 'Asha' } }]);
    const muted = { id: 'b', n: 2, mic: false, cam: false, micOffBy: 'Asha' };
    expect(step.call.seats[1]).toEqual(muted);
    // Sent before they heard of it, or by their camera.
    expect(say(step.call, 'b', { t: 'call.set', what: 'mic', on: true }).call).toBe(step.call);
    const camera = say(step.call, 'b', { t: 'call.set', what: 'cam', on: true, own: true }).call;
    expect(camera.seats[1]).toEqual({ ...muted, cam: true });
    const open = say(camera, 'b', { t: 'call.set', what: 'mic', on: true, own: true }).call;
    expect(open.seats[1]).toEqual({ id: 'b', n: 2, mic: true, cam: true });
  });

  it('a camera too, and nothing for one that is already off, for oneself, or from outside the call [Q-102, Q-103]', () => {
    const call = say(both(), 'b', { t: 'call.set', what: 'cam', on: true, own: true }).call;
    expect(say(call, 'a', { t: 'call.off', id: 'b', what: 'cam' }).say).toBe('Asha turned off Ben’s camera');
    expect(say(call, 'b', { t: 'call.off', id: 'a', what: 'cam' }).call).toBe(call);
    expect(say(call, 'a', { t: 'call.off', id: 'a', what: 'mic' }).call).toBe(call);
    expect(say(call, 'c', { t: 'call.off', id: 'a', what: 'mic' }).call).toBe(call);
  });

  it('passes setup only between two in the call', () => {
    const data = { k: 'again', gen: 1, fresh: false } as const;
    const from = (id: string, to: string) => say(both(), id, { t: 'call.signal', to, data }).send;
    expect(from('a', 'b')).toEqual([{ to: 'b', message: { t: 'call.signal', from: 'a', data } }]);
    expect([from('a', 'c'), from('c', 'a'), from('a', 'a')]).toEqual([undefined, undefined, undefined]);
  });

  it('a lost connection keeps the seat, its number and who turned it off', () => {
    const call = say(both(), 'a', { t: 'call.off', id: 'b', what: 'mic' }).call;
    const away = callAway(call, 'b', true);
    expect(away.seats[1]).toEqual({ ...call.seats[1], away: true });
    expect(callAway(away, 'b', true)).toBe(away);
    expect(callAway(away, 'b', false)).toEqual(call);
    expect(callAway(call, 'c', true)).toBe(call);
  });

  it('knows what becomes of the call when someone goes', () => {
    const call = both();
    const alone = callLeft(call, 'a');
    expect([endsWith(call, 'a'), endsWith(alone, 'b'), endsWith(call, 'c')]).toEqual(['left', 'ended', null]);
    expect(callLeft(call, 'c')).toBe(call);
  });
});
