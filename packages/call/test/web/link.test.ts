import type { Signal } from '@sang/protocol/room';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { linkBase, PeerLink, quietWhenSilent } from '../../src/web/link.ts';

class Pc {
  static made: Pc[] = [];
  connectionState = 'new';
  signalingState = 'stable';
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  onconnectionstatechange: (() => void) | null = null;
  onicecandidate: ((e: { candidate: { toJSON(): object } | null }) => void) | null = null;
  added: unknown[] = [];
  restarts = 0;
  offers = 0;
  lanes: { direction: string; sender: object; receiver: { track: { kind: string } } }[] = [];
  constructor() {
    Pc.made.push(this);
  }
  addTransceiver(kind: string) {
    const lane = {
      direction: 'recvonly',
      sender: { replaceTrack: async () => {}, getParameters: () => ({}) },
      receiver: { track: { kind } },
    };
    this.lanes.push(lane);
    return lane;
  }
  getTransceivers() {
    return this.lanes;
  }
  async createOffer({ iceRestart }: { iceRestart: boolean }) {
    if (iceRestart) this.restarts++;
    return { type: 'offer', sdp: `offer ${++this.offers}` };
  }
  async createAnswer() {
    return { type: 'answer', sdp: `answer to ${this.remoteDescription?.sdp}` };
  }
  async setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    if (this.connectionState === 'closed') throw new Error('closed');
    this.remoteDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
    if (!this.lanes.length) {
      this.addTransceiver('audio');
      this.addTransceiver('video');
    }
  }
  async addIceCandidate(c: unknown) {
    this.added.push(c);
  }
  close() {
    this.connectionState = 'closed';
  }
  is(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const last = () => Pc.made.at(-1) as Pc;

function link(caller: boolean, base = 2_000) {
  const sent: Signal[] = [];
  const l = new PeerLink(
    { caller, base, send: (d) => sent.push(d), iceServers: () => [], onChange: () => {} },
    { audio: null, video: null },
  );
  const sdps = () => sent.filter((s) => s.k === 'sdp');
  return { l, sent, sdps };
}
const offer = (gen: number, turn: number): Signal => ({
  k: 'sdp',
  gen,
  turn,
  sdp: { type: 'offer', sdp: `offer ${turn}` },
});
const answer = (gen: number, turn: number): Signal => ({
  k: 'sdp',
  gen,
  turn,
  sdp: { type: 'answer', sdp: `answer ${turn}` },
});

describe('one connection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Pc.made = [];
    vi.stubGlobal('RTCPeerConnection', Pc);
    vi.stubGlobal('RTCRtpReceiver', { getCapabilities: () => null });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('the caller offers, the other only answers', async () => {
    const a = link(true);
    const b = link(false);
    await pass(0);
    expect(Pc.made).toHaveLength(1);
    expect(a.sent).toEqual([offer(2_001, 1)]);
    expect(b.sent).toEqual([]);
    b.l.receive(a.sent[0] as Signal);
    await pass(0);
    expect(b.sent).toEqual([{ k: 'sdp', gen: 2_001, turn: 1, sdp: { type: 'answer', sdp: 'answer to offer 1' } }]);
    expect(last().lanes.map((l) => l.direction)).toEqual(['sendrecv', 'sendrecv']);
    last().is('connected');
    expect(b.l.state).toBe('on');
  });

  it('addresses go together, and wait for the description they belong to', async () => {
    const a = link(true);
    await pass(0);
    const pc = last();
    for (const n of [1, 2]) pc.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `c${n}` }) } });
    await pass(50);
    expect(a.sent.at(-1)).toEqual({ k: 'ice', gen: 2_001, list: [{ candidate: 'c1' }, { candidate: 'c2' }] });
    a.l.receive({ k: 'ice', gen: 2_001, list: [{ candidate: 'theirs' }] });
    await pass(0);
    expect(pc.added).toEqual([]);
    a.l.receive(answer(2_001, 1));
    await pass(0);
    expect(pc.added).toEqual([{ candidate: 'theirs' }]);
  });

  it('what is left of an old call, an old connection or an old offer changes nothing', async () => {
    const a = link(true, linkBase(2, 1));
    await pass(0);
    a.l.receive(answer(1_001, 1)); // before they joined again
    a.l.receive(answer(2_000, 1));
    a.l.receive(answer(2_001, 7));
    await pass(0);
    expect(last().remoteDescription).toBe(null);
    a.l.receive(answer(2_001, 1));
    await pass(0);
    expect(last().remoteDescription).not.toBe(null);
    const b = link(false);
    b.l.receive(offer(2_002, 3));
    await pass(0);
    const made = Pc.made.length;
    b.l.receive(offer(2_001, 1));
    await pass(0);
    expect([Pc.made.length, b.sdps().length]).toEqual([made, 1]);
  });

  it('a route gone quiet gets a moment, then a new one is looked for', async () => {
    const a = link(true);
    await pass(0);
    a.l.receive(answer(2_001, 1));
    await pass(2_000);
    last().is('connected');
    last().is('disconnected');
    await pass(2_000);
    expect(a.l.state).toBe('on');
    last().is('connected'); // it came back by itself
    await pass(5_000);
    expect(last().restarts).toBe(0);
    last().is('disconnected');
    await pass(2_600);
    expect([a.l.state, last().restarts, Pc.made.length]).toEqual(['connecting', 1, 1]);
  });

  it('keeps trying: the same connection, a new one, then slower', async () => {
    const a = link(true);
    await pass(8_000 + 5_000 * 2);
    expect([Pc.made.length, last().restarts, a.l.state]).toEqual([1, 3, 'connecting']);
    await pass(5_000);
    expect([Pc.made.length, a.l.state]).toEqual([2, 'connecting']);
    await pass(5_000);
    expect(a.l.state).toBe('stuck');
    const before = a.sdps().length;
    await pass(60_000);
    expect(a.sdps().length - before).toBe(6);
    last().is('connected');
    expect(a.l.state).toBe('on');
    a.l.close();
    await pass(60_000);
    expect(last().connectionState).toBe('closed');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says so too when it is always the other side that notices first', async () => {
    const { l } = link(true);
    await pass(0);
    last().is('connected');
    last().is('disconnected');
    await pass(2_400);
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      l.receive({ k: 'again', gen: 2_001, fresh: false });
      seen.push(l.state);
      await pass(4_900);
    }
    expect(seen).toEqual(['connecting', 'connecting', 'connecting', 'connecting', 'stuck']);
    l.close();
  });

  it('a route the other side starts again is given the same moment', async () => {
    const { l } = link(false);
    l.receive(offer(2_001, 1));
    await pass(0);
    last().is('connected');
    l.receive(offer(2_001, 2));
    await pass(0);
    last().is('connecting');
    expect(l.state).toBe('on');
    await pass(2_600);
    expect(l.state).toBe('connecting');
    l.close();
  });

  it('the answering side asks, and two reasons at once start it once', async () => {
    const b = link(false);
    await pass(8_000);
    expect(b.sent).toEqual([{ k: 'again', gen: 2_000, fresh: false }]);
    const a = link(true);
    await pass(2_000);
    a.l.receive(b.sent[0] as Signal);
    a.l.receive(b.sent[0] as Signal);
    a.l.networkChanged();
    await pass(0);
    expect(a.sdps()).toHaveLength(2);
  });

  it('back in the room, a connection that never broke is left alone', async () => {
    const a = link(true);
    await pass(0);
    last().is('connected');
    a.l.roomBack();
    await pass(0);
    expect(a.sdps()).toHaveLength(1);
    const b = link(true);
    await pass(100);
    b.l.roomBack();
    await pass(0);
    expect(b.sdps()).toHaveLength(2);
  });

  it('one that is broken inside is replaced, not repaired', async () => {
    const b = link(false);
    b.l.receive(offer(2_001, 1));
    await pass(0);
    last().is('connected');
    last().close();
    b.l.receive(offer(2_001, 2));
    await pass(1_500);
    expect(b.sent.at(-1)).toEqual({ k: 'again', gen: 2_001, fresh: true });
  });
});

it('asks for silence to cost nothing, in Opus only', () => {
  const sdp =
    'a=rtpmap:63 red/48000/2\r\na=fmtp:63 111/111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\n';
  const asked = quietWhenSilent(sdp);
  expect(asked).toBe(sdp.replace('useinbandfec=1', 'useinbandfec=1;usedtx=1'));
  expect(quietWhenSilent(asked)).toBe(asked);
  expect(quietWhenSilent('v=0\r\n')).toBe('v=0\r\n');
});
