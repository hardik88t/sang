// One direct connection to one other person in the call.
//
// The caller makes every offer and the other side only answers, so two offers never
// cross. Sound and picture each get a lane from the start, and turning a mic or a
// camera on or off only swaps what's in the lane: nothing is agreed on again.
//
// A route that breaks is found again on the same connection first; if that keeps
// failing, a new connection is made. It never stops trying, only slows down.
import type { IceCandidate, Signal } from '@sang/protocol/room';

/** connecting: not there yet, or finding its way back. stuck: no way found, still trying now and then. */
export type LinkState = 'connecting' | 'on' | 'stuck';

const VIDEO_BITRATE = 220_000;
const FIRST_MS = 8_000; // a first connection may take this long
const DROPPED_MS = 2_500; // a route that went quiet may come back by itself
const REPAIR_MS = 5_000; // and each try to find a new one takes at most this
const SLOW_MS = 10_000; // once stuck, one try this often
const SAME_MS = 1_500; // two reasons to start again this close are one
const RESTARTS = 3; // tries on one connection before a new one
const BATCH_MS = 40; // addresses found close together go in one message

/** A pair's connections are numbered from here. A rejoin has a new seat number, so what's left of the old call can't mix in. */
export const SPAN = 1_000;
export const linkBase = (mine: number, theirs: number) => Math.max(mine, theirs) * SPAN;

export interface LinkOptions {
  /** This side makes the offers. */
  caller: boolean;
  base: number;
  send: (data: Signal) => void;
  iceServers: () => RTCIceServer[];
  onChange: () => void;
}

interface Tracks {
  audio: MediaStreamTrack | null;
  video: MediaStreamTrack | null;
}
type Kind = keyof Tracks;
type Want = Omit<Extract<Signal, { k: 'want' }>, 'k'>;

export class PeerLink {
  /** What arrives from them, once there is a connection. */
  readonly remote: Tracks = { audio: null, video: null };
  readonly #opts: LinkOptions;
  readonly #local: Tracks = { audio: null, video: null };
  #pc: RTCPeerConnection | null = null;
  #lanes: { [K in Kind]?: RTCRtpTransceiver } = {};
  #gen: number;
  #turn = 0;
  #state: LinkState = 'connecting';
  #tries = 0;
  #startedAt = -Infinity;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #found: IceCandidate[] = [];
  #foundTimer: ReturnType<typeof setTimeout> | undefined;
  #early: IceCandidate[] = [];
  #theyWant: Want = { fps: null };
  #heardAt = 0;
  #work: Promise<unknown> = Promise.resolve();
  #closed = false;
  /** A step went wrong on this connection: only a new one will do. */
  #spoiled = false;

  constructor(opts: LinkOptions, local: Tracks) {
    this.#opts = opts;
    this.#gen = opts.base;
    Object.assign(this.#local, local);
    if (opts.caller) this.#connect();
    this.#wait(FIRST_MS);
  }

  get state(): LinkState {
    return this.#state;
  }

  /** What this side sends: a track, or nothing. */
  setTrack(kind: Kind, track: MediaStreamTrack | null): void {
    this.#local[kind] = track;
    void this.#lanes[kind]?.sender.replaceTrack(track).catch(() => {});
  }

  receive(data: Signal): void {
    if (this.#closed) return;
    if (data.k === 'want') {
      this.#theyWant = data;
      this.#do(() => this.#tune());
      return;
    }
    if (Math.floor(data.gen / SPAN) * SPAN !== this.#opts.base) return;
    if (data.k === 'again') {
      if (!this.#opts.caller) return;
      // They may not have the current connection yet: then the same offer again does.
      const fresh = data.fresh && data.gen === this.#gen;
      if (this.#pc?.connectionState === 'connected') this.#restart(fresh);
      else if (!this.#justStarted()) this.#retry(fresh);
      return;
    }
    if (data.k === 'sdp')
      this.#do(() =>
        data.sdp.type === 'offer'
          ? this.#answer(data.gen, data.turn, data.sdp)
          : this.#answered(data.gen, data.turn, data.sdp),
      );
    else this.#do(() => this.#addresses(data.gen, data.list));
  }

  /** The network changed under this device: look for a new route now, not when the old one is given up on. */
  networkChanged(): void {
    this.#again(false);
  }

  /** The room is back after a break, and messages in the meantime were lost. */
  roomBack(): void {
    if (this.#state === 'on' && this.#pc?.connectionState === 'connected') return;
    this.#tries = 0;
    this.#set('connecting');
    this.#startedAt = -Infinity; // whatever was started then didn't get through
    this.#again(false);
  }

  /** How loud they are right now, 0 to 1. */
  level(): number {
    const receiver = this.#lanes.audio?.receiver;
    let level = 0;
    for (const source of receiver?.getSynchronizationSources?.() ?? []) {
      // The last packet's level stays there after they stop sending.
      if (source.timestamp <= this.#heardAt) continue;
      this.#heardAt = source.timestamp;
      level = Math.max(level, source.audioLevel ?? 0);
    }
    return level;
  }

  close(): void {
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#drop();
  }

  // One thing at a time: each step changes what the next one finds.
  #do(step: () => Promise<void>): void {
    this.#work = this.#work
      .then(() => (this.#closed ? undefined : step()))
      .catch(() => {
        if (this.#closed) return;
        this.#spoiled = true;
        this.#wait(SAME_MS);
      });
  }

  #set(state: LinkState): void {
    if (this.#state === state) return;
    this.#state = state;
    this.#opts.onChange();
  }

  // Try again, unless it's connected by then.
  #wait(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (this.#pc?.connectionState !== 'connected') this.#retry(false);
    }, ms);
  }

  // A try is one try, whichever side asked for it: both sides say the same about the route.
  #retry(fresh: boolean): void {
    this.#tries++;
    this.#set(this.#tries > RESTARTS + 1 ? 'stuck' : 'connecting');
    this.#again(fresh || this.#spoiled || this.#tries % (RESTARTS + 1) === 0);
    this.#wait(this.#state === 'stuck' ? SLOW_MS : REPAIR_MS);
  }

  #justStarted(): boolean {
    return performance.now() - this.#startedAt < SAME_MS;
  }

  #again(fresh: boolean): void {
    if (this.#closed) return;
    if (this.#opts.caller) this.#restart(fresh);
    else this.#opts.send({ k: 'again', gen: this.#gen, fresh });
  }

  #restart(fresh: boolean): void {
    if (this.#justStarted()) return;
    this.#startedAt = performance.now();
    if (fresh || !this.#pc) this.#connect();
    else this.#do(() => this.#offer(true));
    if (this.#pc?.connectionState !== 'connected') this.#wait(this.#state === 'stuck' ? SLOW_MS : REPAIR_MS);
  }

  // ---- a connection ----

  #connect(): void {
    this.#startedAt = performance.now();
    const pc = this.#open(this.#gen + 1);
    this.#lane('audio', pc.addTransceiver('audio', { direction: 'sendrecv' }));
    this.#lane('video', pc.addTransceiver('video', { direction: 'sendrecv' }));
    this.#do(() => this.#offer(false));
  }

  #open(gen: number): RTCPeerConnection {
    this.#drop();
    this.#spoiled = false;
    this.#gen = gen;
    const pc = new RTCPeerConnection({ iceServers: this.#opts.iceServers(), bundlePolicy: 'max-bundle' });
    this.#pc = pc;
    pc.onicecandidate = ({ candidate }) => {
      if (pc !== this.#pc) return;
      if (candidate) this.#found.push(candidate.toJSON());
      clearTimeout(this.#foundTimer);
      if (candidate) this.#foundTimer = setTimeout(() => this.#sendFound(), BATCH_MS);
      else this.#sendFound();
    };
    pc.ontrack = ({ track }) => {
      if (pc !== this.#pc) return;
      this.remote[track.kind as Kind] = track;
      this.#opts.onChange();
    };
    pc.onconnectionstatechange = () => {
      if (pc === this.#pc) this.#moved(pc.connectionState);
    };
    return pc;
  }

  #drop(): void {
    clearTimeout(this.#foundTimer);
    this.#found = [];
    this.#early = [];
    this.#lanes = {};
    this.#heardAt = 0;
    this.remote.audio = null;
    this.remote.video = null;
    const pc = this.#pc;
    this.#pc = null;
    if (!pc) return;
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.close();
  }

  #moved(state: RTCPeerConnectionState): void {
    if (state === 'connected') {
      clearTimeout(this.#timer);
      this.#tries = 0;
      this.#set('on');
    } else if (state === 'disconnected' || (state === 'connecting' && this.#state === 'on')) {
      this.#wait(DROPPED_MS); // still 'on' until then: it often comes back
    } else if (state === 'failed') {
      this.#wait(0);
    }
  }

  #sendFound(): void {
    if (!this.#found.length) return;
    this.#opts.send({ k: 'ice', gen: this.#gen, list: this.#found });
    this.#found = [];
  }

  async #offer(restart: boolean): Promise<void> {
    const pc = this.#pc;
    if (!pc) return;
    const turn = ++this.#turn;
    await pc.setLocalDescription(await pc.createOffer({ iceRestart: restart }));
    this.#sendDescription(pc, turn);
  }

  async #answer(gen: number, turn: number, offer: RTCSessionDescriptionInit): Promise<void> {
    if (this.#opts.caller || gen < this.#gen) return;
    const pc = gen > this.#gen || !this.#pc ? this.#open(gen) : this.#pc;
    await pc.setRemoteDescription(offer);
    if (pc !== this.#pc) return;
    if (!this.#lanes.audio) {
      for (const lane of pc.getTransceivers()) {
        lane.direction = 'sendrecv';
        this.#lane(lane.receiver.track.kind as Kind, lane);
      }
    }
    await pc.setLocalDescription(await pc.createAnswer());
    this.#sendDescription(pc, turn);
    await this.#takeEarly(pc);
    await this.#tune();
  }

  async #answered(gen: number, turn: number, answer: RTCSessionDescriptionInit): Promise<void> {
    const pc = this.#pc;
    if (
      !pc ||
      !this.#opts.caller ||
      gen !== this.#gen ||
      turn !== this.#turn ||
      pc.signalingState !== 'have-local-offer'
    )
      return;
    await pc.setRemoteDescription(answer);
    await this.#takeEarly(pc);
    await this.#tune();
  }

  async #addresses(gen: number, list: IceCandidate[]): Promise<void> {
    if (gen !== this.#gen || !this.#pc) return;
    this.#early.push(...list);
    if (this.#pc.remoteDescription) await this.#takeEarly(this.#pc);
  }

  async #takeEarly(pc: RTCPeerConnection): Promise<void> {
    const list = this.#early;
    this.#early = [];
    // One from an older offer is refused, and that's fine.
    await Promise.all(list.map((c) => pc.addIceCandidate(c).catch(() => {})));
  }

  #sendDescription(pc: RTCPeerConnection, turn: number): void {
    const sdp = pc.localDescription;
    if (pc !== this.#pc || !sdp || (sdp.type !== 'offer' && sdp.type !== 'answer')) return;
    this.#opts.send({ k: 'sdp', gen: this.#gen, turn, sdp: { type: sdp.type, sdp: quietWhenSilent(sdp.sdp) } });
  }

  // ---- what goes in the lanes ----

  #lane(kind: Kind, lane: RTCRtpTransceiver): void {
    this.#lanes[kind] = lane;
    if (kind === 'audio') sendVoiceTwice(lane);
    void lane.sender.replaceTrack(this.#local[kind]).catch(() => {});
  }

  // Voice goes first when the network can't carry both. The picture is small, and
  // smaller still, or none, for someone who can't use it.
  async #tune(): Promise<void> {
    const { audio, video } = this.#lanes;
    const { fps, vp9 } = this.#theyWant;
    if (audio)
      await change(audio.sender, (enc) => {
        enc.priority = 'high';
        enc.networkPriority = 'high';
      });
    if (video) {
      await change(video.sender, (enc) => {
        enc.maxBitrate = VIDEO_BITRATE;
        enc.active = fps !== 0;
        if (fps) enc.maxFramerate = fps;
        else delete enc.maxFramerate;
      });
      // By itself: a browser that can't choose refuses all of what comes with it.
      await change(video.sender, (enc: Encoding, { codecs }) => {
        const codec = vp9 && codecs.find((c) => /\/vp9$/i.test(c.mimeType));
        if (codec) enc.codec = codec;
        else delete enc.codec;
      });
    }
  }
}

/** Newer than the types that come with TypeScript. */
type Encoding = RTCRtpEncodingParameters & { codec?: RTCRtpCodec };

async function change(
  sender: RTCRtpSender,
  edit: (enc: RTCRtpEncodingParameters, all: RTCRtpSendParameters) => void,
): Promise<void> {
  const params = sender.getParameters();
  const enc = params.encodings?.[0];
  if (!enc) return; // not agreed on yet: it's done again once it is
  edit(enc, params);
  await sender.setParameters(params).catch(() => {});
}

// Each packet also carries the one before it (RED), so a lost one isn't heard.
function sendVoiceTwice(lane: RTCRtpTransceiver): void {
  try {
    const codecs = RTCRtpReceiver.getCapabilities('audio')?.codecs ?? [];
    const red = codecs.filter((c) => /\/red$/i.test(c.mimeType));
    if (red.length) lane.setCodecPreferences([...red, ...codecs.filter((c) => !red.includes(c))]);
  } catch {
    /* plain Opus, then */
  }
}

/** Asks the other side to send next to nothing while nobody speaks (Opus DTX). */
export function quietWhenSilent(sdp: string): string {
  const opus = /^a=rtpmap:(\d+) opus\/48000/im.exec(sdp)?.[1];
  if (!opus || /usedtx=1/.test(sdp)) return sdp;
  return sdp.replace(new RegExp(`^(a=fmtp:${opus} [^\\r\\n]*)`, 'm'), '$1;usedtx=1');
}
