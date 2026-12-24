import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomUser } from '@sang/core';
import { createUnifiedCall, lastCall, rememberCall, type CallStatus } from '../call';

class Track { readyState = 'live'; constructor(public kind: string) {} stop() { this.readyState = 'ended'; } }
class Stream { constructor(private t: Track[] = []) {} getTracks() { return this.t; } getAudioTracks() { return this.t.filter((x) => x.kind === 'audio'); } getVideoTracks() { return this.t.filter((x) => x.kind === 'video'); } addTrack(x: Track) { this.t.push(x); } }
let pcs: Pc[] = [];
let blocked: string[] = [];
class Pc {
  onnegotiationneeded: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  connectionState = 'new'; signalingState = 'stable';
  localDescription: { type: string; toJSON: () => unknown } | null = null;
  remoteDescription: unknown = null;
  restarts = 0; closed = false;
  constructor() { pcs.push(this); }
  transceivers: string[] = [];
  getTransceivers() { return this.transceivers; }
  addTransceiver(kind: string) { this.transceivers.push(kind); queueMicrotask(() => this.onnegotiationneeded?.()); }
  addTrack() { queueMicrotask(() => this.onnegotiationneeded?.()); return { getParameters: () => ({}), setParameters: async () => {}, replaceTrack: async () => {} }; }
  async setLocalDescription() { const type = this.remoteDescription ? 'answer' : 'offer'; this.localDescription = { type, toJSON: () => ({ type }) }; }
  async setRemoteDescription(d: unknown) { this.remoteDescription = d; }
  restartIce() { this.restarts++; }
  close() { this.closed = true; }
}

let left: unknown[];
let sent: Array<Record<string, unknown>>;
let st: CallStatus;
const user = (id: number, name: string): RoomUser => ({ id, name, call: { cam: false, mic: true } });
const offers = () => sent.filter((m) => m.type === 'call-rtc' && (m.data as { description?: { type: string } }).description?.type === 'offer').map((m) => m.to);

beforeEach(() => {
  vi.useFakeTimers();
  pcs = []; sent = []; blocked = []; left = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { hostname: 'localhost' });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async (c: { audio?: unknown; video?: unknown }) => { const kind = c.video ? 'video' : 'audio'; if (blocked.includes(kind)) throw new Error('no'); return new Stream([new Track(kind)]); } } });
  vi.stubGlobal('MediaStream', Stream);
  vi.stubGlobal('RTCPeerConnection', Pc);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function inCall(myId: number, others: RoomUser[], want = { mic: true, cam: false }) {
  const call = createUnifiedCall({ send: (m) => sent.push(m), onChange: (s) => { st = s; }, getHeadphones: () => false, onLeft: (l) => left.push(l) });
  call.setRoom(myId, others);
  await call.join(want);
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

const told = () => sent.filter((m) => m.type === 'call').map((m) => (m.on ? [m.mic, m.cam, m.unmute ?? false] : 'left'));

describe('in the call until they leave', () => {
  it('mic and camera go on and off by themselves; both off stays in', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    expect([st.joined, st.mic, st.cam]).toEqual([true, true, false]);
    await call.toggleMic();
    expect([st.joined, st.mic, st.cam, st.remote.has(2)]).toEqual([true, false, false, true]);
    expect(st.local!.getTracks()).toHaveLength(0);
    await call.toggleCam();
    await call.toggleMic();
    expect([st.mic, st.cam]).toEqual([true, true]);
    call.leave();
    expect([st.joined, st.mic, st.cam]).toEqual([false, false, false]);
    expect(told()).toEqual([[true, false, false], [false, false, false], [false, true, false], [true, true, true], 'left']);
    expect(left).toEqual([{ mic: false, cam: false }, { mic: false, cam: true }, { mic: true, cam: true }]);
  });

  it('joins with the camera only: no sound is taken or sent', async () => {
    await inCall(1, [user(2, 'Bob')], { mic: false, cam: true });
    expect([st.mic, st.cam]).toEqual([false, true]);
    expect(st.local!.getTracks().map((t) => t.kind)).toEqual(['video']);
    expect(told()).toEqual([[false, true, false]]);
  });

  it('joins with both off, and still offers a way to hear the others', async () => {
    await inCall(1, [user(2, 'Bob')], { mic: false, cam: false });
    expect(st.joined).toBe(true);
    expect(pcs[0]!.transceivers).toEqual(['audio']);
    expect(offers()).toEqual([2]);
  });

  it('a mic that can’t be had: in the call without it, saying so', async () => {
    blocked = ['audio'];
    const call = await inCall(1, [user(2, 'Bob')], { mic: true, cam: true });
    expect([st.joined, st.mic, st.cam]).toEqual([true, false, true]);
    expect(st.error).toBe('No microphone found');
    await call.toggleMic();
    expect([st.joined, st.joining, st.mic]).toEqual([true, false, false]);
    expect(left).toEqual([]);
  });

  it('leaving while the browser still asks for the mic', async () => {
    const call = createUnifiedCall({ send: (m) => sent.push(m), onChange: (s) => { st = s; }, getHeadphones: () => false });
    call.setRoom(1, [user(2, 'Bob')]);
    const going = call.join({ mic: true, cam: true });
    call.leave();
    await going;
    expect([st.joined, st.joining, st.mic, st.cam]).toEqual([false, false, false, false]);
    expect(sent.filter((m) => m.type === 'call')).toEqual([]);
  });

  it('remembers how they left their mic and camera; the first time, mic on and camera off', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(lastCall()).toEqual({ mic: true, cam: false });
    rememberCall({ mic: false, cam: true });
    expect(lastCall()).toEqual({ mic: false, cam: true });
    store.set('wp-call', 'broken');
    expect(lastCall()).toEqual({ mic: true, cam: false });
  });
});

describe('muting someone for everyone', () => {
  it('asks the server, and changes nothing here by itself', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    call.muteOther(2);
    call.muteOther(9);
    expect(sent.filter((m) => m.type === 'call-mute')).toEqual([{ type: 'call-mute', id: 2 }]);
    expect(st.mic).toBe(true);
  });

  it('muted by someone: the mic closes, they stay, and only their own press ends it', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    call.hush();
    expect([st.joined, st.mic, st.hushed]).toEqual([true, false, true]);
    expect(st.local!.getTracks()).toHaveLength(0);
    await call.toggleCam();
    expect([st.mic, st.hushed]).toEqual([false, true]);
    await call.toggleMic();
    expect([st.mic, st.hushed]).toEqual([true, false]);
    expect(told().at(-1)).toEqual([true, true, true]);
    expect(left).toEqual([{ mic: true, cam: true }, { mic: true, cam: true }]);
  });

  it('someone whose mic is off never shows as talking', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    call.setRoom(1, [{ id: 2, name: 'Bob', call: { cam: false, mic: false, muted: true } }]);
    expect(st.speaking.size).toBe(0);
  });
});

describe('turning someone’s camera off for everyone', () => {
  it('asks the server; here, only their own press turns it back on', async () => {
    const call = await inCall(1, [user(2, 'Bob')], { mic: true, cam: true });
    call.camOffOther(2);
    call.camOffOther(9);
    expect(sent.filter((m) => m.type === 'call-cam-off')).toEqual([{ type: 'call-cam-off', id: 2 }]);
    call.hushCam();
    expect([st.joined, st.mic, st.cam]).toEqual([true, true, false]);
    expect(st.local!.getTracks().map((t) => t.kind)).toEqual(['audio']);
    await call.toggleMic();
    expect(left).toEqual([{ mic: false, cam: true }]); // off by someone else isn't how they left it
    await call.toggleCam();
    expect(sent.filter((m) => m.type === 'call').at(-1)).toMatchObject({ cam: true, mic: false, uncam: true });
  });
});

describe('hold to talk', () => {
  it('on while held, off after, and not how they left their mic', async () => {
    const call = await inCall(1, [user(2, 'Bob')], { mic: false, cam: false });
    await call.talk(true);
    expect([st.mic, st.talking]).toEqual([true, true]);
    expect(st.local!.getTracks().map((t) => t.kind)).toEqual(['audio']);
    await call.talk(false);
    expect([st.joined, st.mic, st.talking]).toEqual([true, false, false]);
    expect(st.local!.getTracks()).toHaveLength(0);
    expect(told()).toEqual([[false, false, false], [true, false, true], [false, false, false]]);
    expect(left).toEqual([]);
  });

  it('let go before the mic was there: nothing goes out', async () => {
    const call = await inCall(1, [user(2, 'Bob')], { mic: false, cam: false });
    const going = call.talk(true);
    void call.talk(false);
    await going;
    expect([st.mic, st.talking, st.joining]).toEqual([false, false, false]);
    expect(st.local!.getTracks()).toHaveLength(0);
    expect(told()).toEqual([[false, false, false]]);
  });

  it('does nothing with the mic already on, or outside the call', async () => {
    const call = await inCall(1, [user(2, 'Bob')]);
    await call.talk(true);
    await call.talk(false);
    expect(st.mic).toBe(true);
    call.leave();
    await call.talk(true);
    expect(st.mic).toBe(false);
  });

  it('muted by someone while holding: off at once, and letting go is quiet', async () => {
    const call = await inCall(1, [user(2, 'Bob')], { mic: false, cam: false });
    await call.talk(true);
    call.hush();
    const n = told().length;
    await call.talk(false);
    expect([st.mic, st.talking]).toEqual([false, false]);
    expect(told()).toHaveLength(n);
  });
});

describe('the headphones and Bluetooth settings during a call', () => {
  const asked: Array<Record<string, unknown>> = [];
  let mics: Track[];
  let set: { headphones: boolean; own: boolean; noise?: 'clear' | 'standard' | 'original' } = { headphones: false, own: false };
  const BT = [{ kind: 'audioinput', deviceId: 'default', label: 'Default' }, { kind: 'audioinput', deviceId: 'bt', label: 'Bluetooth headset' }, { kind: 'audioinput', deviceId: 'own', label: 'Speakerphone' }];
  const start = async (want = { mic: true, cam: false }) => {
    asked.length = 0; mics = []; set = { headphones: false, own: false };
    vi.stubGlobal('navigator', { mediaDevices: {
      enumerateDevices: async () => BT,
      getUserMedia: async (c: { audio: Record<string, unknown> }) => { if (blocked.includes('audio')) throw new Error('no'); asked.push(c.audio); mics.push(new Track('audio')); return new Stream([mics.at(-1)!]); },
    } });
    const call = createUnifiedCall({ send: (m) => sent.push(m), onChange: (s) => { st = s; }, getHeadphones: () => set.headphones, getAvoidBluetoothMic: () => set.own, getNoiseCancel: () => set.noise || 'standard' });
    call.setRoom(1, [user(2, 'Bob')]);
    await call.join(want);
    return call;
  };

  it('an open mic takes them on at once, and nobody is told anything', async () => {
    const call = await start();
    const n = sent.length;
    set.headphones = true;
    await call.resetMic();
    expect(asked.map((a) => a.echoCancellation)).toEqual([true, false]);
    set.own = true;
    await call.resetMic();
    expect(asked[2]!.deviceId).toEqual({ ideal: 'own' });
    set.own = false;
    await call.resetMic();
    expect(asked[3]!.deviceId).toBeUndefined();
    expect(mics.map((t) => t.readyState)).toEqual(['ended', 'ended', 'ended', 'live']);
    expect([st.joined, st.mic, st.joining]).toEqual([true, true, false]);
    expect(sent).toHaveLength(n);
    await call.resetMic();
    expect(asked).toHaveLength(4);
  });

  it('a muted mic stays muted, and has them when it’s next on', async () => {
    const call = await start({ mic: false, cam: false });
    set.headphones = true;
    await call.resetMic();
    expect(asked).toEqual([]);
    expect(st.mic).toBe(false);
    await call.toggleMic();
    expect(asked[0]!.echoCancellation).toBe(false);
  });

  it('muted by someone while it changes: it stays off', async () => {
    const call = await start();
    set.headphones = true;
    const going = call.resetMic();
    await Promise.resolve();
    await Promise.resolve();
    call.hush();
    await going;
    expect(st.mic).toBe(false);
    expect(mics.every((t) => t.readyState === 'ended')).toBe(true);
  });

  it('a mic that won’t open again is off, and the others are told', async () => {
    const call = await start();
    set.headphones = true;
    blocked = ['audio'];
    await call.resetMic();
    expect([st.joined, st.mic]).toEqual([true, false]);
    expect(told().at(-1)).toEqual([false, false, false]);
  });

  it('asks the browser for its own effects only with Standard, and for none with headphones on the others', async () => {
    const call = await start();
    const last = () => { const a = asked.at(-1)!; return [a.echoCancellation, a.noiseSuppression, a.autoGainControl]; };
    expect(last()).toEqual([true, true, true]);
    set.noise = 'original';
    await call.resetMic();
    expect(last()).toEqual([true, false, false]);
    for (const one of ['headphones', 'own'] as const) {
      set = { headphones: false, own: false, noise: 'original', [one]: true };
      await call.resetMic();
      expect(last()).toEqual([false, false, false]);
    }
  });

  it('without Sang’s own (it can’t load here), uses the browser’s and keeps the mic', async () => {
    set.noise = 'clear';
    const call = await start();
    set.noise = 'clear';
    await call.resetMic();
    expect(asked.at(-1)).toMatchObject({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    expect(st.mic).toBe(true);
  });
});

describe('a device too busy for the film', () => {
  const asked = () => sent.filter((m) => m.type === 'call-rtc' && (m.data as { fps?: number }).fps).map((m) => (m.data as { fps: number }).fps);

  it('asks for fewer pictures a second, two steps at most, and tells newcomers', async () => {
    const ann = { ...user(1, 'Ann'), call: { cam: true, mic: true } };
    const call = await inCall(2, [ann]);
    call.easeVideo(); call.easeVideo(); call.easeVideo();
    expect(asked()).toEqual([6, 3]);
    call.setRoom(2, [ann, user(3, 'Cat')]);
    expect(asked()).toEqual([6, 3, 3]);
  });

  it('does nothing in a call without pictures', async () => {
    (await inCall(2, [user(1, 'Ann')])).easeVideo();
    expect(asked()).toEqual([]);
  });
});
