import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomUser } from '@sang/core';
import { createUnifiedCall, type CallStatus } from '../call';

class Track { readyState = 'live'; constructor(public kind: string) {} stop() { this.readyState = 'ended'; } }
class Stream { constructor(private t: Track[] = []) {} getTracks() { return this.t; } getAudioTracks() { return this.t.filter((x) => x.kind === 'audio'); } addTrack(x: Track) { this.t.push(x); } }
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

describe('muting one person for yourself', () => {
  it('mutes only them, and tells nobody', async () => {
    const call = await inCall(1, [user(2, 'Bob'), user(3, 'Cat')]);
    const before = sent.length;
    call.setMuted(3, true);
    expect([st.remote.get(2)!.muted, st.remote.get(3)!.muted]).toEqual([false, true]);
    expect(sent.length).toBe(before);
    call.setMuted(3, false);
    expect(st.remote.get(3)!.muted).toBe(false);
  });

  it('stays while they drop and come back, or this device does', async () => {
    const call = await inCall(1, [user(2, 'Bob'), user(3, 'Cat')]);
    call.setMuted(3, true);
    call.setRoom(1, [user(2, 'Bob')]);
    call.setRoom(1, [user(2, 'Bob'), user(7, 'Cat')]);
    expect(st.remote.get(7)!.muted).toBe(true);
    call.setRoom(9, [user(2, 'Bob'), user(7, 'Cat')]);
    expect([st.remote.get(2)!.muted, st.remote.get(7)!.muted]).toEqual([false, true]);
  });

  it('ends with the call', async () => {
    const call = await inCall(1, [user(3, 'Cat')]);
    call.setMuted(3, true);
    call.leave();
    await call.toggleVoice();
    expect(st.remote.get(3)!.muted).toBe(false);
  });
});
