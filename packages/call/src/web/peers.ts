import { createStore, type Readable, shallowEqual } from '@sang/kit';
import type { CallSeat, Signal } from '@sang/protocol/room';
import { type LinkState, linkBase, PeerLink } from './link.ts';
import { ThroughRoom } from './through-room.ts';
import { Voices } from './voices.ts';

export interface Other extends Omit<CallSeat, 'away' | 'through'> {
  away: boolean;
  /** room: no way between the two devices, so the voices go through the room, without pictures. */
  link: LinkState | 'room';
  video: MediaStream | null;
}

export interface PeersOptions {
  /** To one other device in the call, through the room. Lost when the room is away. */
  signal: (to: string, data: Signal) => void;
  /** Tells the room whom to hear through it: all of them, each time. */
  through: (ids: string[]) => void;
  /** A piece of this device's voice, for whoever hears it through the room. */
  voice: (bytes: Uint8Array<ArrayBuffer>) => void;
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
  madeAt: number;
  /** There has been a way between the two devices. */
  reached: boolean;
  /** Heard through the room, and the sound of it once it's there. */
  through: boolean;
  roomSound: MediaStreamTrack | null;
}

const SPEAKING_LEVEL = 0.02;
const SPEAKING_HOLD_MS = 450;
const LISTEN_MS = 120;
/** A first connection may take this long before the room carries the voices. */
const PATIENCE_MS = 4_000;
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
  readonly #room: ThroughRoom;
  #me = '';
  /** Someone hears this device through the room. */
  #heardByRoom = false;
  /** How many pictures a second this device can use: null is as many as there are. */
  #fps: number | null = null;
  #vp9 = false;

  constructor(opts: PeersOptions) {
    this.#opts = opts;
    this.#room = new ThroughRoom(opts.voice);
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
    this.#me = mine.id;
    this.#heardByRoom = seats.some((s) => s.through?.includes(mine.id));
    this.#speak();
    // Another list than the room has: it forgot, or didn't hear.
    const wanted = this.#throughRoom();
    if (wanted.length !== (mine.through?.length ?? 0) || !wanted.every((id) => mine.through?.includes(id)))
      this.#opts.through(wanted);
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
    const now = performance.now();
    const none = { video: null, spokeAt: Number.NEGATIVE_INFINITY, reached: false, through: false, roomSound: null };
    this.#peers.set(seat.id, { seat, base, link, madeAt: now, ...none });
    if (this.#fps !== null || this.#vp9) this.#askForPictures(seat.id);
  }

  receive(from: string, data: Signal) {
    this.#peers.get(from)?.link.receive(data);
  }

  /** A piece of a voice that came through the room. */
  receiveBytes(bytes: Uint8Array) {
    this.#room.receive(bytes);
  }

  /** From a tap, when the browser held the sound back. */
  hear() {
    this.voices.play();
    this.#room.wake();
  }

  /** The mic or the camera of this device opened, closed or changed. */
  sendTracks() {
    const { audio, video } = this.#opts.tracks();
    for (const { link } of this.#peers.values()) {
      link.setTrack('audio', audio);
      link.setTrack('video', video);
    }
    this.#speak();
  }

  /** Asks everyone for so many pictures a second; 0 is none. */
  wantPictures(fps: number | null) {
    if (this.#fps === fps) return;
    this.#fps = fps;
    for (const id of this.#peers.keys()) this.#askForPictures(id);
  }
  /** And in this kind, from whoever can make it. */
  wantVp9(on: boolean) {
    if (this.#vp9 === on) return;
    this.#vp9 = on;
    for (const id of this.#peers.keys()) this.#askForPictures(id);
  }

  networkChanged() {
    for (const { link } of this.#peers.values()) link.networkChanged();
  }

  clear() {
    for (const id of [...this.#peers.keys()]) this.#drop(id);
    this.#heardByRoom = false;
    this.#speak();
    this.#listen();
    this.#draw();
  }

  #askForPictures(to: string) {
    this.#opts.signal(to, { k: 'want', fps: this.#fps, ...(this.#vp9 ? { vp9: true } : {}) });
  }

  #moved(id: string) {
    const peer = this.#peers.get(id);
    if (!peer) return;
    this.#route(id, peer);
    const { video } = peer.link.remote;
    if ((peer.video?.getVideoTracks()[0] ?? null) !== video) peer.video = video ? new MediaStream([video]) : null;
    this.#draw();
  }

  // ---- through the room, while there's no way between the two devices ----

  #throughRoom = () => [...this.#peers].filter(([, peer]) => peer.through).map(([id]) => id);
  #speak() {
    this.#room.speak(this.#heardByRoom ? this.#opts.tracks().audio : null);
  }

  #route(id: string, peer: Peer) {
    const direct = peer.link.state === 'on';
    peer.reached ||= direct;
    const waited = peer.reached || performance.now() - peer.madeAt > PATIENCE_MS;
    const through = !direct && waited && this.#room.works;
    if (through !== peer.through) {
      peer.through = through;
      this.#opts.through(this.#throughRoom());
      if (through) void this.#hearByRoom(id, peer);
      else this.#hush(peer);
    }
    this.voices.set(id, peer.roomSound ?? peer.link.remote.audio);
  }

  async #hearByRoom(id: string, peer: Peer) {
    const sound = await this.#room.hear(peer.seat.n);
    if (!peer.through) return this.#hush(peer); // found a way meanwhile, or left
    peer.roomSound = sound;
    this.#route(id, peer);
    this.#draw();
  }

  #hush(peer: Peer) {
    peer.through = false;
    peer.roomSound = null;
    this.#room.forget(peer.seat.n);
  }

  #drop(id: string) {
    const peer = this.#peers.get(id);
    if (!peer) return;
    this.#peers.delete(id);
    peer.link.close();
    this.#hush(peer);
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
      if (!peer.reached && !peer.through) this.#route(id, peer);
      const level = peer.through ? this.#room.level(peer.seat.n) : peer.link.level();
      if (level > SPEAKING_LEVEL) peer.spokeAt = now;
      if (peer.seat.mic && now - peer.spokeAt < SPEAKING_HOLD_MS) speaking.add(id);
    }
    this.#speaking.set(speaking);
  }

  #draw() {
    this.#others.set(
      [...this.#peers.values()]
        .sort((a, b) => a.seat.n - b.seat.n)
        .map((peer) => {
          const { through, away, ...seat } = peer.seat;
          const both = peer.roomSound && through?.includes(this.#me);
          const way = both ? ({ link: 'room', video: null } as const) : { link: peer.link.state, video: peer.video };
          return { ...seat, away: Boolean(away), ...way };
        }),
    );
  }
}
