// The call of the room this device is in, from joining until leaving. The mic and the
// camera are each on or off by themselves meanwhile, both off included, and the
// others are heard either way.
//
// The page reads four small stores and calls the methods; it never waits for the
// network or a device itself. The room gives a seat. Losing the room for a moment
// changes nothing here: sound and pictures go straight between the devices, and the
// seat is held.
import type { CallToPage, CallToServer, Device as Kind, Seat, Signal } from '../wire';
import { Device } from './device';
import { linkBase, PeerLink, type LinkState } from './link';
import { micSetup, openCamera, openMic, VIDEO, Workbench } from './media';
import type { SoundChoices } from './sound';
import { alike, createStore, type Store } from './store';
import { Voices } from './voices';

export interface Switches { mic: boolean; cam: boolean }

export interface Self extends Switches {
  inCall: boolean;
  /** Joining, or opening the mic or the camera. */
  busy: boolean;
  /** Who in the call turned it off, until its owner turns it on again. */
  micOffBy: string | null;
  camOffBy: string | null;
  /** Holding their own circle to talk while muted, and live. */
  talking: boolean;
  /** Not hearing the call, on this device only. */
  deaf: boolean;
  /** Said once, in words for the person. Empty: nothing went wrong. */
  error: string;
  video: MediaStream | null;
}

export interface Other extends Omit<Seat, 'away'> {
  away: boolean;
  link: LinkState;
  video: MediaStream | null;
}

export interface CallOptions {
  /** To the room. False when it can't be sent now: what matters is sent again once the room is back. */
  send: (msg: CallToServer) => boolean;
  sound: () => SoundChoices;
  iceServers: () => RTCIceServer[];
  /** They pressed their own mic or camera: how they'll join next time. */
  onSwitched?: (left: Switches) => void;
  /** Someone else turned this person's mic or camera off. */
  onTurnedOff?: (what: Kind, by: string) => void;
}

// A device too busy to show the film: fewer pictures a second in the call, both ways,
// one step each time it's still too busy, until the call ends. Same size and shape.
const EASED_FPS = [6, 3];
const SPEAKING_LEVEL = 0.02;
const SPEAKING_HOLD_MS = 450;
const LISTEN_MS = 120;

const NOBODY: ReadonlySet<string> = new Set();
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

interface Peer { seat: Seat; base: number; link: PeerLink; video: MediaStream | null; spokeAt: number }

export class CallSession {
  readonly #opts: CallOptions;
  readonly #bench = new Workbench();
  readonly #voices = new Voices();
  readonly #mic: Device;
  readonly #cam: Device;
  readonly #peers = new Map<string, Peer>();
  readonly #self = createStore<Self>({
    inCall: false, busy: false, mic: false, cam: false, micOffBy: null, camOffBy: null, talking: false, deaf: false, error: '', video: null,
  }, alike);
  readonly #others = createStore<readonly Other[]>([], (a, b) => a.length === b.length && a.every((o, i) => alike(o, b[i]!)));
  readonly #speaking = createStore<ReadonlySet<string>>(NOBODY, same);

  #me: string | null = null;
  #roomOpen = false;
  /** The next list of seats is the first since the room came back. */
  #catchingUp = false;
  /** out: not in a call. asked: waiting for a seat. in: sitting. */
  #stage: 'out' | 'asked' | 'in' = 'out';
  /** They have had a seat since joining: being asked again is not something to show. */
  #sat = false;
  /** Which joining this is, so what an earlier one was waiting for doesn't count. */
  #visit = 0;
  #seat: Seat | null = null;
  #wanted: Switches = { mic: false, cam: false };
  /** Switched on by their own press while the room was away, so the room must hear it. */
  #pressed: { [K in Kind]?: true } = {};
  #talking = false;
  #eased = 0;
  #hidden = false;
  #listening: ReturnType<typeof setInterval> | undefined;
  #video: { track: MediaStreamTrack; stream: MediaStream } | null = null;

  constructor(opts: CallOptions) {
    this.#opts = opts;
    this.#mic = new Device({ setup: () => micSetup(opts.sound()), open: () => openMic(opts.sound(), this.#bench), onChange: () => this.#moved() });
    this.#cam = new Device({ setup: async () => 'camera', open: () => openCamera(this.#fps()), onChange: () => this.#moved() });
    globalThis.addEventListener?.('online', this.#networkChanged);
    globalThis.navigator?.mediaDevices?.addEventListener?.('devicechange', this.soundChanged);
  }

  // ---- what the page draws ----

  get self(): Store<Self> { return this.#self; }
  /** Everyone else in the call, in the order they joined, the same on every device. */
  get others(): Store<readonly Other[]> { return this.#others; }
  /** Who is speaking now. Apart from `others`, because it changes all the time. */
  get speaking(): Store<ReadonlySet<string>> { return this.#speaking; }
  /** The browser holds the call's sound back until a tap: `hear` from it. */
  get blocked(): Store<boolean> { return this.#voices.blocked; }

  // ---- what the person does ----

  /** Into the call, with the mic and camera as asked. One that can't be had stays off. */
  async join(want: Switches): Promise<void> {
    if (this.#stage !== 'out') return;
    const visit = ++this.#visit;
    this.#wanted = { ...want };
    this.#say('');
    this.#ask();
    const [mic, cam] = await Promise.all([want.mic && this.#mic.set(true), want.cam && this.#cam.set(true)]);
    if (visit !== this.#visit) return;
    this.#wanted = { mic: this.#wanted.mic && mic, cam: this.#wanted.cam && cam };
    this.#say([this.#mic.error, this.#cam.error].filter(Boolean).join('. '));
    this.#tell();
  }

  leave(): void {
    if (this.#stage === 'out') return;
    this.#opts.send({ type: 'call.leave' });
    this.#end();
  }

  async toggleMic(): Promise<void> {
    this.#talking = false;
    await this.#press('mic', !this.#wanted.mic);
    this.#switched();
  }

  async toggleCam(): Promise<void> {
    await this.#press('cam', !this.#wanted.cam);
    this.#switched();
  }

  /** Hold to talk: the mic is on from pressing until letting go. Not how they left it. */
  async talk(on: boolean): Promise<void> {
    if (on === this.#talking || (on && (this.#stage !== 'in' || this.#wanted.mic))) return;
    this.#talking = on;
    if (!(await this.#press('mic', on))) this.#talking = false;
    this.#draw();
  }

  /** Turn someone else's mic or camera off, for everyone. The server decides, and tells them. */
  turnOff(id: string, what: Kind): void {
    if (this.#stage === 'in' && this.#peers.has(id)) this.#opts.send({ type: 'call.off', id, what });
  }

  deafen(on: boolean): void {
    this.#voices.deafen(on);
    this.#self.set({ ...this.#self.get(), deaf: on });
  }

  /** From a tap, when the browser held the sound back. */
  hear(): void { this.#voices.play(); }

  // ---- what the page notices ----

  /** A sound setting changed, or something was plugged in: an open mic opens again if it should. */
  soundChanged = (): void => { void this.#mic.refresh(); };

  /** This device can't keep up with the film. */
  ease(): void {
    const pictures = Boolean(this.#cam.track) || [...this.#peers.values()].some((p) => p.seat.cam);
    if (this.#stage === 'out' || !pictures || this.#eased >= EASED_FPS.length) return;
    this.#eased++;
    const fps = this.#fps()!;
    // The camera itself slows down too: its own circle and the sending both cost.
    void this.#cam.raw?.applyConstraints({ ...VIDEO, frameRate: { ideal: fps, max: fps } }).catch(() => {});
    this.#askForPictures();
  }

  /** Whether this page is on the screen. Off it, nobody sends it pictures; the voices go on. */
  shown(on: boolean): void {
    if (this.#hidden === !on) return;
    this.#hidden = !on;
    if (on && this.#mic.track) this.#bench.wake();
    this.#askForPictures();
  }

  // ---- what the room says ----

  /** In the room, as this person; null while the connection is lost. */
  room(me: string | null): void {
    this.#roomOpen = me !== null;
    if (me === null) return;
    this.#catchingUp = true;
    if (me !== this.#me) {
      // Someone new to the room: the seat and the connections were the old one's.
      this.#dropAll();
      this.#seat = null;
      this.#me = me;
    }
  }

  receive(msg: CallToPage): void {
    if (msg.type === 'call.seats') this.#seats(msg.seats);
    else if (msg.type === 'call.signal') this.#peers.get(msg.from)?.link.receive(msg.data);
    else if (msg.type === 'call.off') this.#turnedOff(msg.what, msg.by);
    else if (this.#stage === 'asked') {
      this.#end();
      this.#say(msg.type === 'call.full' ? `Call is full (${msg.max} max)` : 'Calls are off in this room');
    }
  }

  dispose(): void {
    this.leave();
    globalThis.removeEventListener?.('online', this.#networkChanged);
    globalThis.navigator?.mediaDevices?.removeEventListener?.('devicechange', this.soundChanged);
  }

  // ---- the seat ----

  #ask(): void {
    this.#stage = 'asked';
    if (!this.#roomOpen) return;            // asked again when it's back
    const { mic, cam } = this.#wanted;
    this.#opts.send({ type: 'call.join', mic, cam: cam && this.#cam.live, video: cam });
  }

  #seats(seats: Seat[]): void {
    const first = this.#catchingUp;
    this.#catchingUp = false;
    const mine = seats.find((s) => s.id === this.#me) ?? null;
    if (this.#stage === 'out') {
      // Left while the room was away: it still holds the seat.
      if (mine && first) this.#opts.send({ type: 'call.leave' });
      return;
    }
    if (!mine) {
      if (first) this.#ask();               // the room forgot, or never heard
      else if (this.#stage === 'in') this.#end();       // calls were turned off
      return;
    }
    this.#seat = mine;
    this.#stage = 'in';
    this.#sat = true;
    if (first) {
      // Turned off while the room was away, unless they turned it on again since.
      if (mine.micOffBy && !this.#pressed.mic) this.#turnedOff('mic', mine.micOffBy);
      if (mine.camOffBy && !this.#pressed.cam) this.#turnedOff('cam', mine.camOffBy);
    }
    this.#seatOthers(seats, mine);
    if (first) {
      for (const { link } of this.#peers.values()) link.roomBack();
      this.#askForPictures();
    }
    this.#tell();
    this.#draw();
  }

  #seatOthers(seats: Seat[], mine: Seat): void {
    const here = new Set(seats.map((s) => s.id));
    for (const id of this.#peers.keys()) if (!here.has(id)) this.#drop(id);
    for (const seat of seats) {
      if (seat.id === mine.id) continue;
      const base = linkBase(mine.n, seat.n);
      const had = this.#peers.get(seat.id);
      if (had && had.base === base && had.seat.n === seat.n) {
        const back = had.seat.away && !seat.away;
        had.seat = seat;
        // What was sent to them meanwhile is lost.
        if (back) {
          had.link.roomBack();
          this.#askForPictures(seat.id);
        }
        continue;
      }
      this.#drop(seat.id);
      this.#peers.set(seat.id, { seat, base, link: this.#link(seat.id, mine.id < seat.id, base), video: null, spokeAt: -Infinity });
    }
    this.#listen();
  }

  /** Says how this person's mic and camera are, if the room has it differently. */
  #tell(): void {
    if (this.#stage !== 'in' || !this.#roomOpen || !this.#seat) return;
    // Still opening: not worth saying it's off for that moment.
    const now = { mic: this.#mic.live || (this.#wanted.mic && this.#mic.opening), cam: this.#cam.live };
    for (const what of ['mic', 'cam'] as const) {
      const on = now[what];
      if (on === this.#seat[what]) continue;
      this.#seat = { ...this.#seat, [what]: on };
      this.#opts.send({ type: 'call.set', what, on, ...(on && this.#pressed[what] ? { own: true } : {}) });
      if (on) delete this.#pressed[what];
    }
  }

  #end(): void {
    this.#stage = 'out';
    this.#sat = false;
    this.#visit++;
    this.#seat = null;
    this.#wanted = { mic: false, cam: false };
    this.#pressed = {};
    this.#talking = false;
    this.#eased = 0;
    this.#dropAll();
    void this.#mic.set(false);
    void this.#cam.set(false);
    this.#draw();
  }

  // ---- mic and camera ----

  async #press(kind: Kind, on: boolean): Promise<boolean> {
    if (this.#stage === 'out') return false;
    const visit = this.#visit;
    const device = kind === 'mic' ? this.#mic : this.#cam;
    this.#wanted[kind] = on;
    if (on) {
      this.#pressed[kind] = true;
      if (this.#seat) this.#seat = { ...this.#seat, [kind === 'mic' ? 'micOffBy' : 'camOffBy']: undefined };
      this.#say('');
    } else delete this.#pressed[kind];
    const isOn = await device.set(on);
    if (visit !== this.#visit) return false;
    if (this.#wanted[kind] && !isOn) {
      this.#wanted[kind] = false;
      this.#say(device.error);
    }
    this.#tell();
    this.#draw();
    return isOn;
  }

  #turnedOff(what: Kind, by: string): void {
    if (this.#stage === 'out' || !this.#seat) return;
    const device = what === 'mic' ? this.#mic : this.#cam;
    const was = this.#wanted[what];
    this.#wanted[what] = false;
    if (what === 'mic') this.#talking = false;
    this.#seat = { ...this.#seat, [what]: false, [what === 'mic' ? 'micOffBy' : 'camOffBy']: by };
    void device.set(false);
    this.#draw();
    if (was) this.#opts.onTurnedOff?.(what, by);
  }

  // Turned off by someone else isn't how they left it.
  #switched(): void {
    if (this.#stage === 'out') return;
    const { mic, cam } = this.#wanted;
    this.#opts.onSwitched?.({ mic: mic || Boolean(this.#seat?.micOffBy), cam: cam || Boolean(this.#seat?.camOffBy) });
  }

  /** The mic or the camera opened, closed, or was taken away. */
  #moved(): void {
    for (const { link } of this.#peers.values()) {
      link.setTrack('audio', this.#mic.track);
      link.setTrack('video', this.#cam.track);
    }
    if (this.#stage === 'in') {
      // Taken away, and it couldn't be opened again.
      for (const [kind, device] of [['mic', this.#mic], ['cam', this.#cam]] as const) {
        if (!this.#wanted[kind] || device.track || device.opening || !device.error) continue;
        this.#wanted[kind] = false;
        this.#say(device.error);
      }
      this.#tell();
    }
    this.#draw();
  }

  // ---- the others ----

  #link(id: string, caller: boolean, base: number): PeerLink {
    const link = new PeerLink({
      caller,
      base,
      send: (data: Signal) => { if (this.#roomOpen) this.#opts.send({ type: 'call.signal', to: id, data }); },
      iceServers: this.#opts.iceServers,
      onChange: () => this.#linkMoved(id),
    }, { audio: this.#mic.track, video: this.#cam.track });
    const fps = this.#theirFps();
    if (fps !== null && this.#roomOpen) this.#opts.send({ type: 'call.signal', to: id, data: { k: 'want', fps } });
    return link;
  }

  #linkMoved(id: string): void {
    const peer = this.#peers.get(id);
    if (!peer) return;
    const { audio, video } = peer.link.remote;
    this.#voices.set(id, audio);
    if ((peer.video?.getVideoTracks()[0] ?? null) !== video) peer.video = video ? new MediaStream([video]) : null;
    this.#draw();
  }

  #drop(id: string): void {
    const peer = this.#peers.get(id);
    if (!peer) return;
    this.#peers.delete(id);
    peer.link.close();
    this.#voices.set(id, null);
  }

  #dropAll(): void {
    for (const id of [...this.#peers.keys()]) this.#drop(id);
    this.#listen();
  }

  #networkChanged = (): void => { for (const { link } of this.#peers.values()) link.networkChanged(); };

  #fps(): number | null { return EASED_FPS[this.#eased - 1] ?? null; }
  #theirFps(): number | null { return this.#hidden ? 0 : this.#fps(); }

  #askForPictures(who: string | null = null): void {
    if (!this.#roomOpen) return;
    for (const to of who === null ? this.#peers.keys() : [who]) this.#opts.send({ type: 'call.signal', to, data: { k: 'want', fps: this.#theirFps() } });
  }

  #listen(): void {
    if (this.#peers.size && !this.#listening) this.#listening = setInterval(() => this.#whoSpeaks(), LISTEN_MS);
    if (!this.#peers.size && this.#listening) {
      clearInterval(this.#listening);
      this.#listening = undefined;
      this.#speaking.set(NOBODY);
    }
  }

  #whoSpeaks(): void {
    const now = performance.now();
    const speaking = new Set<string>();
    for (const [id, peer] of this.#peers) {
      if (peer.link.level() > SPEAKING_LEVEL) peer.spokeAt = now;
      if (peer.seat.mic && now - peer.spokeAt < SPEAKING_HOLD_MS) speaking.add(id);
    }
    this.#speaking.set(speaking);
  }

  // ---- drawing ----

  #say(error: string): void {
    this.#self.set({ ...this.#self.get(), error });
    this.#draw();
  }

  #draw(): void {
    const track = this.#cam.track;
    if (this.#video?.track !== track) this.#video = track ? { track, stream: new MediaStream([track]) } : null;
    const was = this.#self.get();
    this.#self.set({
      ...was,
      inCall: this.#sat,
      busy: this.#stage !== 'out' && (!this.#sat || this.#mic.opening || this.#cam.opening),
      mic: this.#wanted.mic && this.#mic.live,
      cam: this.#wanted.cam && Boolean(track),
      micOffBy: this.#seat?.micOffBy ?? null,
      camOffBy: this.#seat?.camOffBy ?? null,
      talking: this.#talking && this.#mic.live,
      video: this.#video?.stream ?? null,
    });
    this.#others.set([...this.#peers.values()]
      .sort((a, b) => a.seat.n - b.seat.n)
      .map(({ seat, link, video }) => ({ ...seat, away: Boolean(seat.away), link: link.state, video })));
  }
}
