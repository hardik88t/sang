// As much of a browser as the call needs, with a mic, a camera and connections a test decides about.
import { vi } from 'vitest';

interface Lane {
  direction: string;
  sending: object | null;
  /** How loud the other one is, 0 to 1. */
  loud: number;
  sender: { replaceTrack(track: object | null): Promise<void>; getParameters(): object };
  receiver: { track: { kind: string }; getSynchronizationSources(): object[] };
}
let packets = 0;

/** A connection that goes nowhere until a test says so. */
export class Pc {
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
  lanes: Lane[] = [];
  constructor() {
    Pc.made.push(this);
  }
  addTransceiver(kind: string) {
    const lane: Lane = {
      direction: 'recvonly',
      sending: null,
      loud: 0,
      sender: {
        replaceTrack: async (track) => {
          lane.sending = track;
        },
        getParameters: () => ({}),
      },
      receiver: {
        track: { kind },
        // A packet for every time it's asked.
        getSynchronizationSources: () => [{ timestamp: ++packets, audioLevel: lane.loud }],
      },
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

export class Track {
  muted = false;
  enabled = true;
  stopped = false;
  onended: (() => void) | null = null;
  onmute: (() => void) | null = null;
  onunmute: (() => void) | null = null;
  readonly kind: string;
  readonly asked: MediaTrackConstraints;
  constructor(kind = 'audio', asked: MediaTrackConstraints = {}) {
    this.kind = kind;
    this.asked = asked;
  }
  stop() {
    this.stopped = true;
  }
  async applyConstraints(asked: MediaTrackConstraints) {
    Object.assign(this.asked, asked);
  }
}

class Stream {
  readonly tracks: Track[];
  constructor(tracks: Track[] = []) {
    this.tracks = tracks;
  }
  getTracks = () => this.tracks;
  getAudioTracks = () => this.tracks.filter((t) => t.kind === 'audio');
  getVideoTracks = () => this.tracks.filter((t) => t.kind === 'video');
}

/** The mics and cameras of a device that asks its person first. */
export class Devices {
  /** Every one that was opened, oldest first. */
  made: Track[] = [];
  /** What the browser answers: null gives one, `wait` lets it go on asking. */
  refuses: string | null = null;
  #waiting: (() => void)[] | null = null;

  reset() {
    this.made = [];
    this.refuses = null;
    this.#waiting = null;
  }
  wait() {
    this.#waiting = [];
  }
  answer() {
    for (const go of this.#waiting ?? []) go();
    this.#waiting = null;
  }
  open = (kind: string) => this.made.filter((t) => t.kind === kind && !t.stopped);
  /** Open, and not resting. */
  hearing = () => this.open('audio').filter((t) => t.enabled);

  getUserMedia = async (want: MediaStreamConstraints) => {
    const waiting = this.#waiting;
    if (waiting) await new Promise<void>((go) => waiting.push(go));
    if (this.refuses) throw new DOMException('no', this.refuses);
    const [kind, asked] = Object.entries(want)[0] as [string, MediaTrackConstraints];
    const track = new Track(kind, { ...asked });
    this.made.push(track);
    return new Stream([track]);
  };
  enumerateDevices = async () => [];
  addEventListener() {}
  removeEventListener() {}
}

/** Puts it all in place, with time that stands still. `vi.unstubAllGlobals` and `vi.useRealTimers` end it. */
export function aBrowser(devices = new Devices()): Devices {
  vi.useFakeTimers();
  Pc.made = [];
  vi.stubGlobal('RTCPeerConnection', Pc);
  vi.stubGlobal('RTCRtpReceiver', { getCapabilities: () => null });
  vi.stubGlobal('MediaStream', Stream);
  vi.stubGlobal(
    'Audio',
    class {
      paused = true;
      pause() {}
      async play() {}
    },
  );
  vi.stubGlobal('navigator', { mediaDevices: devices });
  return devices;
}
