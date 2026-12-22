import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomUser } from '@sang/core';
import { createUnifiedCall, type CallStatus } from '../call';

class Track { readyState = 'live'; constructor(public kind: string) {} stop() { this.readyState = 'ended'; } }
class Stream { constructor(private t: Track[] = []) {} getTracks() { return this.t; } getAudioTracks() { return this.t.filter((x) => x.kind === 'audio'); } getVideoTracks() { return this.t.filter((x) => x.kind === 'video'); } addTrack(x: Track) { this.t.push(x); } }
let pcs: Pc[] = [];
class Pc {
  onnegotiationneeded: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  connectionState = 'new'; signalingState = 'stable';
  localDescription: { type: string; toJSON: () => unknown } | null = null;
  remoteDescription: unknown = null;
  restarts = 0; closed = false;
  constructor() { pcs.push(this); }
  addTrack() { queueMicrotask(() => this.onnegotiationneeded?.()); return { getParameters: () => ({}), setParameters: async () => {}, replaceTrack: async () => {} }; }
  async setLocalDescription() { const type = this.remoteDescription ? 'answer' : 'offer'; this.localDescription = { type, toJSON: () => ({ type }) }; }
  async setRemoteDescription(d: unknown) { this.remoteDescription = d; }
  restartIce() { this.restarts++; }
  close() { this.closed = true; }
}

let sent: Array<Record<string, unknown>>;
let st: CallStatus;
const user = (id: number, name: string): RoomUser => ({ id, name, call: { cam: false, mic: true } });
const offers = () => sent.filter((m) => m.type === 'call-rtc' && (m.data as { description?: { type: string } }).description?.type === 'offer').map((m) => m.to);

beforeEach(() => {
  vi.useFakeTimers();
  pcs = []; sent = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { hostname: 'localhost' });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => new Stream([new Track('audio')]) } });
  vi.stubGlobal('MediaStream', Stream);
  vi.stubGlobal('RTCPeerConnection', Pc);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function inCall(myId: number, others: RoomUser[]) {
  const call = createUnifiedCall({ send: (m) => sent.push(m), onChange: (s) => { st = s; }, getHeadphones: () => false });
  call.setRoom(myId, others);
  await call.toggleVoice();
  await vi.advanceTimersByTimeAsync(0);
  return call;
}

describe('a new pair on a call', () => {
  it('only one side offers: the one who was here first', async () => {
    await inCall(2, [user(1, 'Ann'), user(3, 'Cat')]);
    expect(offers()).toEqual([3]);
  });

  it('the other side offers after all when nothing comes', async () => {
    await inCall(2, [user(1, 'Ann')]);
    expect(offers()).toEqual([]);
    await vi.advanceTimersByTimeAsync(4_100);
    expect(offers()).toEqual([1]);
  });

  it('answers an offer, and adds none of its own', async () => {
    const call = await inCall(2, [user(1, 'Ann')]);
    await call.signal(1, { description: { type: 'offer', sdp: '' } });
    pcs[0]!.connectionState = 'connected';
    await vi.advanceTimersByTimeAsync(20_000);
    expect(offers()).toEqual([]);
  });

  it('a pair that gets nowhere is tried again', async () => {
    await inCall(1, [user(2, 'Bob')]);
    await vi.advanceTimersByTimeAsync(8_100);
    expect(pcs[0]!.restarts).toBe(1);
  });
});

describe('muting someone for everyone', () => {
  const mics = () => sent.filter((m) => m.type === 'call').map((m) => [m.mic, m.unmute ?? false]);

  it('asks the server, and changes nothing here by itself', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    call.muteOther(2);
    call.muteOther(9);
    expect(sent.filter((m) => m.type === 'call-mute')).toEqual([{ type: 'call-mute', id: 2 }]);
    expect([st.mic, st.hushed]).toEqual([true, false]);
  });

  it('muted by someone: the mic closes, the call and its sound go on', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    call.hush();
    expect([st.joined, st.voice, st.mic, st.hushed]).toEqual([true, true, false, true]);
    expect(st.local?.getAudioTracks() ?? []).toHaveLength(0);
    await call.setFocus(true);
    await call.setFocus(false);
    expect([st.mic, st.hushed]).toEqual([false, true]);
    expect(mics().at(-1)).toEqual([false, false]);
  });

  it('their own press of the mic talks again, the next one leaves', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    call.hush();
    await call.toggleVoice();
    expect([st.joined, st.mic, st.hushed]).toEqual([true, true, false]);
    expect(mics().at(-1)).toEqual([true, true]);
    await call.toggleVoice();
    expect(st.joined).toBe(false);
  });

  it('the mic on their own circle: off and on, never leaving', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    await call.toggleOwnMic();
    expect([st.joined, st.voice, st.mic, st.hushed]).toEqual([true, true, false, true]);
    expect(mics().at(-1)).toEqual([false, false]);
    call.hush();                                   // someone mutes them too: nothing changes
    await call.toggleOwnMic();
    expect([st.joined, st.mic, st.hushed]).toEqual([true, true, false]);
    expect(mics().at(-1)).toEqual([true, true]);
    call.hush();                                   // muted by someone: the same press talks again
    await call.toggleOwnMic();
    expect(st.mic).toBe(true);
  });

  it('the ear and a mute don’t undo each other', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    await call.toggleOwnMic();
    await call.setFocus(true);
    await call.toggleOwnMic();                     // the ear holds the mic: nothing changes
    expect([st.focus, st.hushed, st.mic]).toEqual([true, true, false]);
    await call.setFocus(false);
    expect([st.focus, st.hushed, st.mic]).toEqual([false, true, false]);
    await call.toggleOwnMic();
    await call.setFocus(true);
    await call.setFocus(false);
    expect([st.hushed, st.mic]).toEqual([false, true]);
  });

  it('with only a camera on, it turns the mic on', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async (c: { video?: unknown }) => new Stream([new Track(c.video ? 'video' : 'audio')]) } });
    const call = createUnifiedCall({ send: (m) => sent.push(m), onChange: (s) => { st = s; }, getHeadphones: () => false });
    call.setRoom(1, [user(2, 'Bob')]);
    await call.toggleVideo();
    expect([st.joined, st.voice]).toEqual([true, false]);
    await call.toggleOwnMic();
    expect([st.voice, st.mic]).toEqual([true, true]);
  });

  it('leaving ends it', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    call.hush();
    call.leave();
    await call.toggleVoice();
    expect([st.mic, st.hushed]).toEqual([true, false]);
  });
});
