import { createStore, type Readable, shallowEqual } from '@sang/kit';
import type { CallSeat, Signal } from '@sang/protocol/room';
import { type LinkState, linkBase, PeerLink } from './link.ts';
import { Voices } from './voices.ts';

export interface Other extends Omit<CallSeat, 'away'> {
  away: boolean;
  link: LinkState;
  video: MediaStream | null;
}

export interface PeersOptions {
  /** To one other device in the call, through the room. Lost when the room is away. */
  signal: (to: string, data: Signal) => void;
  iceServers: () => RTCIceServer[];
  /** What this device sends now. */
  tracks: () => { audio: MediaStreamTrack | null; video: MediaStreamTrack | null };
}

interface Peer {
  seat: CallSeat;
  base: number;
  link: PeerLink;
  video: MediaStream | null;
  spokeAt: number;
}

const SPEAKING_LEVEL = 0.02;
const SPEAKING_HOLD_MS = 450;
const LISTEN_MS = 120;
const NOBODY: ReadonlySet<string> = new Set();

/** Everyone else in the call: a connection to each, their voice, their picture, and who is speaking. */
export class Peers {
  readonly voices = new Voices();
  readonly #opts: PeersOptions;
  readonly #peers = new Map<string, Peer>();
  readonly #others = createStore<readonly Other[]>(
    [],
    (a, b) => a.length === b.length && a.every((other, i) => shallowEqual(other, b[i])),
  );
  readonly #speaking = createStore(NOBODY, (a, b) => a.size === b.size && [...a].every((id) => b.has(id)));
  #listening: ReturnType<typeof setInterval> | undefined;
  /** How many pictures a second this device can use: null is as many as there are. */
  #fps: number | null = null;

  constructor(opts: PeersOptions) {
    this.#opts = opts;
  }

  /** In the order they joined, the same on every device. */
  get others(): Readable<readonly Other[]> {
    return this.#others;
  }
  get speaking(): Readable<ReadonlySet<string>> {
    return this.#speaking;
  }
  get anyCamera(): boolean {
    return [...this.#peers.values()].some((p) => p.seat.cam);
  }
  has(id: string): boolean {
    return this.#peers.has(id);
  }

  /** Who sits there now, `mine` among them. `again`: the room was away, and what was sent meanwhile is lost. */
  seat(seats: readonly CallSeat[], mine: CallSeat, again: boolean) {
    const here = new Set(seats.map((s) => s.id));
    for (const id of this.#peers.keys()) if (!here.has(id)) this.#drop(id);
    for (const seat of seats) if (seat.id !== mine.id) this.#seatOne(seat, mine, again);
    this.#listen();
    this.#draw();
  }

  #seatOne(seat: CallSeat, mine: CallSeat, again: boolean) {
    const base = linkBase(mine.n, seat.n);
    const had = this.#peers.get(seat.id);
    if (had?.base === base && had.seat.n === seat.n) {
      const back = again || (had.seat.away && !seat.away);
      had.seat = seat;
      if (!back) return;
      had.link.roomBack();
      this.#askForPictures(seat.id);
      return;
    }
    this.#drop(seat.id);
    const link = new PeerLink(
      {
        caller: mine.id < seat.id,
        base,
        send: (data) => this.#opts.signal(seat.id, data),
        iceServers: this.#opts.iceServers,
        onChange: () => this.#moved(seat.id),
      },
      this.#opts.tracks(),
    );
    this.#peers.set(seat.id, { seat, base, link, video: null, spokeAt: Number.NEGATIVE_INFINITY });
    if (this.#fps !== null) this.#askForPictures(seat.id);
  }

  receive(from: string, data: Signal) {
    this.#peers.get(from)?.link.receive(data);
  }

  /** The mic or the camera of this device opened, closed or changed. */
  sendTracks() {
    const { audio, video } = this.#opts.tracks();
    for (const { link } of this.#peers.values()) {
      link.setTrack('audio', audio);
      link.setTrack('video', video);
    }
  }

  /** Asks everyone for so many pictures a second; 0 is none. */
  wantPictures(fps: number | null) {
    if (this.#fps === fps) return;
    this.#fps = fps;
    for (const id of this.#peers.keys()) this.#askForPictures(id);
  }

  networkChanged() {
    for (const { link } of this.#peers.values()) link.networkChanged();
  }

  clear() {
    for (const id of [...this.#peers.keys()]) this.#drop(id);
    this.#listen();
    this.#draw();
  }

  #askForPictures(to: string) {
    this.#opts.signal(to, { k: 'want', fps: this.#fps });
  }

  #moved(id: string) {
    const peer = this.#peers.get(id);
    if (!peer) return;
    const { audio, video } = peer.link.remote;
    this.voices.set(id, audio);
    if ((peer.video?.getVideoTracks()[0] ?? null) !== video) peer.video = video ? new MediaStream([video]) : null;
    this.#draw();
  }

  #drop(id: string) {
    const peer = this.#peers.get(id);
    if (!peer) return;
    this.#peers.delete(id);
    peer.link.close();
    this.voices.set(id, null);
  }

  #listen() {
    if (this.#peers.size && !this.#listening) this.#listening = setInterval(() => this.#whoSpeaks(), LISTEN_MS);
    if (!this.#peers.size && this.#listening) {
      clearInterval(this.#listening);
      this.#listening = undefined;
      this.#speaking.set(NOBODY);
    }
  }

  #whoSpeaks() {
    const now = performance.now();
    const speaking = new Set<string>();
    for (const [id, peer] of this.#peers) {
      if (peer.link.level() > SPEAKING_LEVEL) peer.spokeAt = now;
      if (peer.seat.mic && now - peer.spokeAt < SPEAKING_HOLD_MS) speaking.add(id);
    }
    this.#speaking.set(speaking);
  }

  #draw() {
    this.#others.set(
      [...this.#peers.values()]
        .sort((a, b) => a.seat.n - b.seat.n)
        .map(({ seat, link, video }) => ({ ...seat, away: Boolean(seat.away), link: link.state, video })),
    );
  }
}
