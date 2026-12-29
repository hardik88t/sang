import { describe, expect, it } from 'vitest';
import { callAway, callLeft, callMessage, callRules, NO_CALL, readCallMessage, seatsMessage, type CallState, type Step } from '../src/server';
import type { CallToServer } from '../src/wire';

const names: Record<string, string> = { a: 'Asha', b: 'Ben', c: 'Cy' };
const rules = { on: true, max: 2 };
const as = (id: string) => ({ id, name: names[id]! });
const say = (call: CallState, id: string, msg: CallToServer, r = rules): Step => callMessage(call, as(id), msg, r, (x) => names[x]!);
const join: CallToServer = { type: 'call.join', mic: true, cam: false, video: false };
const both = () => say(say(NO_CALL, 'a', join).call, 'b', join).call;

describe('seats', () => {
  it('the first starts it, the next joins, and they sit in that order', () => {
    const first = say(NO_CALL, 'a', join);
    expect(first.say).toBe('Asha started a call');
    const second = say(first.call, 'b', join);
    expect(second.say).toBe('Ben joined the call');
    expect(second.call.seats).toEqual([{ id: 'a', n: 1, mic: true, cam: false }, { id: 'b', n: 2, mic: true, cam: false }]);
    expect(seatsMessage(second.call, rules)).toEqual({ type: 'call.seats', seats: second.call.seats, max: 2 });
  });

  it('says it is a video call though the camera is still opening', () => {
    expect(say(NO_CALL, 'a', { ...join, video: true }).say).toBe('Asha started a video call');
  });

  it('is full at its number, and nobody is sent out when that gets lower', () => {
    const full = say(both(), 'c', join);
    expect(full.send).toEqual([{ to: 'c', msg: { type: 'call.full', max: 2 } }]);
    expect(full.say).toBeUndefined();
    const call = both();
    expect(callRules(call, { on: true, max: 1 }).call).toBe(call);
  });

  it('calls turned off: nobody gets in, and the one going on ends', () => {
    const off = { on: false, max: 2 };
    expect(say(NO_CALL, 'a', join, off).send).toEqual([{ to: 'a', msg: { type: 'call.closed' } }]);
    expect(callRules(both(), off).call.seats).toEqual([]);
  });

  it('asking again for a seat you have gives the same one, said to everyone again', () => {
    const call = both();
    const again = say(call, 'a', join);
    expect(again.call).not.toBe(call);
    expect(again.call).toEqual(call);
    expect(again.say).toBeUndefined();
  });

  it('a rejoin is a new seat', () => {
    const left = say(both(), 'a', { type: 'call.leave' });
    expect(left.say).toBe('Asha left the call');
    expect(say(left.call, 'a', join).call.seats.map((s) => [s.id, s.n])).toEqual([['b', 2], ['a', 3]]);
    expect(say(left.call, 'b', { type: 'call.leave' }).say).toBe('Ben ended the call');
  });

  it('turning someone off holds until their own press', () => {
    const step = say(both(), 'a', { type: 'call.off', id: 'b', what: 'mic' });
    expect(step.say).toBe('Asha muted Ben');
    expect(step.send).toEqual([{ to: 'b', msg: { type: 'call.off', what: 'mic', by: 'Asha' } }]);
    const muted = { id: 'b', n: 2, mic: false, cam: false, micOffBy: 'Asha' };
    expect(step.call.seats[1]).toEqual(muted);
    // Sent before they heard of it, or by their camera.
    const late = say(step.call, 'b', { type: 'call.set', what: 'mic', on: true }).call;
    expect(late).toBe(step.call);
    const camera = say(step.call, 'b', { type: 'call.set', what: 'cam', on: true, own: true }).call;
    expect(camera.seats[1]).toEqual({ ...muted, cam: true });
    expect(say(camera, 'b', { type: 'call.set', what: 'mic', on: true, own: true }).call.seats[1]).toEqual({ id: 'b', n: 2, mic: true, cam: true });
  });

  it('a camera too, and nothing for one that is already off, for oneself, or from outside the call', () => {
    const call = say(both(), 'b', { type: 'call.set', what: 'cam', on: true, own: true }).call;
    expect(say(call, 'a', { type: 'call.off', id: 'b', what: 'cam' }).say).toBe('Asha turned off Ben’s camera');
    expect(say(call, 'b', { type: 'call.off', id: 'a', what: 'cam' }).call).toBe(call);
    expect(say(call, 'a', { type: 'call.off', id: 'a', what: 'mic' }).call).toBe(call);
    expect(say(call, 'c', { type: 'call.off', id: 'a', what: 'mic' }).call).toBe(call);
  });

  it('passes setup only between two in the call', () => {
    const data = { k: 'again', gen: 1, fresh: false } as const;
    const from = (id: string, to: string) => say(both(), id, { type: 'call.signal', to, data }).send;
    expect(from('a', 'b')).toEqual([{ to: 'b', msg: { type: 'call.signal', from: 'a', data } }]);
    expect(from('a', 'c')).toBeUndefined();
    expect(from('c', 'a')).toBeUndefined();
    expect(from('a', 'a')).toBeUndefined();
  });

  it('a lost connection keeps the seat, its number and who turned it off', () => {
    const call = say(both(), 'a', { type: 'call.off', id: 'b', what: 'mic' }).call;
    const away = callAway(call, 'b', true).call;
    expect(away.seats[1]).toEqual({ ...call.seats[1], away: true });
    expect(callAway(away, 'b', true).call).toBe(away);
    expect(callAway(away, 'b', false).call).toEqual(call);
    expect(callAway(call, 'c', true).call).toBe(call);
  });

  it('leaving the room leaves the call, in the same line', () => {
    const one = callLeft(both(), 'a');
    expect(one.say).toBe(' (and the call)');
    expect(callLeft(one.call, 'b').say).toBe(', which ended the call');
    expect(callLeft(one.call, 'c')).toEqual({ call: one.call });
  });
});

describe('what a page may say', () => {
  it('reads a message, and drops what is not in it', () => {
    expect(readCallMessage({ type: 'call.set', what: 'mic', on: true, own: true, extra: 1 })).toEqual({ type: 'call.set', what: 'mic', on: true, own: true });
    expect(readCallMessage({ type: 'call.signal', to: 'b', data: { k: 'ice', gen: 1, list: [{ candidate: 'x', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: null }] } })).toBeTruthy();
  });

  it.each([
    null, 'call.join', { type: 'call.join' }, { type: 'call.set', what: 'screen', on: true },
    { type: 'call.off', id: '', what: 'mic' }, { type: 'call.off', id: 4, what: 'mic' },
    { type: 'call.signal', to: 'b', data: { k: 'sdp', gen: 1, turn: 1, sdp: { type: 'rollback', sdp: '' } } },
    { type: 'call.signal', to: 'b', data: { k: 'sdp', gen: 1, turn: 1, sdp: { type: 'offer', sdp: 'x'.repeat(32_001) } } },
    { type: 'call.signal', to: 'b', data: { k: 'want', fps: 500 } },
  ])('is no message: %j', (raw) => {
    expect(readCallMessage(raw)).toBeNull();
  });
});
