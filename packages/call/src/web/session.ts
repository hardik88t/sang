// The call of the room this device is in, from joining until leaving. The mic and the camera are each on
// or off by themselves meanwhile, both off included, and the others are heard either way.
//
// The page reads four small stores and calls the methods; it never waits for the network or a device
// itself. The room gives a seat. Losing the room for a moment changes nothing here: sound and pictures go
// straight between the devices, and the seat is held.
import { createStore, type Readable, shallowEqual } from '@sang/kit';
import type { CallDevice, CallSeat } from '@sang/protocol/room';
import type { RoomClient } from '@sang/room-client';
import { Device } from './device.ts';
import { Easing } from './easing.ts';
import { cameraAt, micSetup, openCamera, openMic, Workbench } from './media.ts';
import { type Other, Peers } from './peers.ts';
import type { SoundChoices } from './sound.ts';

export interface Switches {
  mic: boolean;
  cam: boolean;
}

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

export interface CallOptions {
  sound: () => SoundChoices;
  iceServers: () => RTCIceServer[];
  /** They pressed their own mic or camera: how they'll join next time. */
  onSwitched?: (left: Switches) => void;
  /** Someone else turned this person's mic or camera off. */
  onTurnedOff?: (what: CallDevice, by: string) => void;
}

const OFF_BY = { mic: 'micOffBy', cam: 'camOffBy' } as const;
const NOBODY_IN: Self = {
  inCall: false,
  busy: false,
  mic: false,
  cam: false,
  micOffBy: null,
  camOffBy: null,
  talking: false,
  deaf: false,
  error: '',
  video: null,
};

export class CallSession {
  readonly #room: RoomClient;
  readonly #opts: CallOptions;
  readonly #bench = new Workbench();
  readonly #devices: Record<CallDevice, Device>;
  readonly #peers: Peers;
  readonly #easing = new Easing(() => this.#eased());
  readonly #self = createStore(NOBODY_IN, shallowEqual);
  readonly #seated = createStore<readonly CallSeat[]>([]);
  readonly #stops: (() => void)[];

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
  #seat: CallSeat | null = null;
  #wanted: Switches = { mic: false, cam: false };
  /** Switched on by their own press while the room was away, so the room must hear it. */
  #pressed: { [K in CallDevice]?: true } = {};
  #talking = false;
  #hidden = false;
  #video: { track: MediaStreamTrack; stream: MediaStream } | null = null;

  /** Make it before the room is joined: a room says who sits in the call right after the welcome. */
  constructor(room: RoomClient, opts: CallOptions) {
    this.#room = room;
    this.#opts = opts;
    this.#devices = {
      mic: new Device({
        setup: () => micSetup(opts.sound()),
        open: () => openMic(opts.sound(), this.#bench),
        onChange: () => this.#moved(),
      }),
      cam: new Device({
        setup: async () => 'camera',
        open: () => openCamera(this.#easing.fps),
        onChange: () => this.#moved(),
      }),
    };
    this.#peers = new Peers({
      signal: (to, data) => void room.send({ t: 'call.signal', to, data }),
      through: (ids) => void room.send({ t: 'call.through', ids }),
      voice: (bytes) => void room.sendBytes(bytes),
      iceServers: opts.iceServers,
      tracks: () => ({ audio: this.#devices.mic.track, video: this.#devices.cam.track }),
    });
    this.#stops = [
      room.status.subscribe(() => this.#roomMoved()),
      room.on('call.seats', ({ seats }) => this.#seats(seats)),
      room.on('call.signal', ({ from, data }) => this.#peers.receive(from, data)),
      room.onBytes((bytes) => this.#peers.receiveBytes(bytes)),
      room.on('call.off', ({ what, by }) => this.#turnedOff(what, by)),
      room.on('call.full', ({ max }) => this.#refused(`Call is full (${max} max)`)),
      room.on('call.closed', () => this.#refused('Calls are off in this room')),
    ];
    globalThis.addEventListener?.('online', this.#networkChanged);
    globalThis.navigator?.mediaDevices?.addEventListener?.('devicechange', this.soundChanged);
  }

  // ---- what the page draws ----

  get self(): Readable<Self> {
    return this.#self;
  }
  /** Everyone in the room's call, you in it or not. */
  get seats(): Readable<readonly CallSeat[]> {
    return this.#seated;
  }
  /** Everyone else in the call, in the order they joined, the same on every device. */
  get others(): Readable<readonly Other[]> {
    return this.#peers.others;
  }
  /** Who is speaking now. Apart from `others`, because it changes all the time. */
  get speaking(): Readable<ReadonlySet<string>> {
    return this.#peers.speaking;
  }
  /** The browser holds the call's sound back until a tap: `hear` from it. */
  get blocked(): Readable<boolean> {
    return this.#peers.voices.blocked;
  }

  // ---- what the person does ----

  /** Into the call, with the mic and camera as asked. One that can't be had stays off. */
  async join(want: Switches): Promise<void> {
    if (this.#stage !== 'out') return;
    const visit = ++this.#visit;
    const { mic, cam } = this.#devices;
    this.#wanted = { ...want };
    this.#say('');
    this.#ask();
    await Promise.all([want.mic && mic.set(true), want.cam && cam.set(true)]);
    if (visit !== this.#visit) return;
    // As they are now, not as they were asked for: one of them may have been pressed since, and be opening still.
    const had = ({ track, opening }: Device) => Boolean(track) || opening;
    this.#wanted = { mic: this.#wanted.mic && had(mic), cam: this.#wanted.cam && had(cam) };
    this.#say([mic.error, cam.error].filter(Boolean).join('. '));
    this.#tell();
  }

  leave(): void {
    if (this.#stage === 'out') return;
    this.#room.send({ t: 'call.leave' });
    this.#end();
  }

  /** The other way from what they see: one that is still opening shows as off, and a press then means on. */
  async toggle(what: CallDevice): Promise<void> {
    if (what === 'mic') this.#talking = false;
    await this.#press(what, !this.#self.get()[what]);
    if (this.#stage === 'out') return;
    // Turned off by someone else isn't how they left it.
    const left = (kind: CallDevice) => this.#wanted[kind] || Boolean(this.#seat?.[OFF_BY[kind]]);
    this.#opts.onSwitched?.({ mic: left('mic'), cam: left('cam') });
  }

  /** Hold to talk: the mic is on from pressing until letting go. Not how they left it. */
  async talk(on: boolean): Promise<void> {
    if (on === this.#talking || (on && (this.#stage !== 'in' || this.#wanted.mic))) return;
    this.#talking = on;
    if (!(await this.#press('mic', on))) this.#talking = false;
    this.#draw();
  }

  /** Turn someone else's mic or camera off, for everyone. The room decides, and tells them. */
  turnOff(id: string, what: CallDevice): void {
    if (this.#stage === 'in' && this.#peers.has(id)) this.#room.send({ t: 'call.off', id, what });
  }

  deafen(on: boolean): void {
    this.#peers.voices.deafen(on);
    this.#self.update((self) => ({ ...self, deaf: on }));
  }

  /** From a tap, when the browser held the sound back. */
  hear(): void {
    this.#peers.hear();
  }

  // ---- what the page notices ----

  /** A sound setting changed, or something was plugged in: an open mic opens again if it should. */
  soundChanged = (): void => void this.#devices.mic.refresh();

  /** This device can't keep up with the film. */
  ease(): void {
    if (this.#stage !== 'out' && (this.#devices.cam.track || this.#peers.anyCamera)) this.#easing.strained();
  }

  /** Whether this page is on the screen. Off it, nobody sends it pictures; the voices go on. */
  shown(on: boolean): void {
    this.#hidden = !on;
    if (on && this.#devices.mic.track) this.#bench.wake();
    this.#peers.wantPictures(this.#hidden ? 0 : this.#easing.fps);
  }

  dispose(): void {
    this.leave();
    for (const stop of this.#stops) stop();
    globalThis.removeEventListener?.('online', this.#networkChanged);
    globalThis.navigator?.mediaDevices?.removeEventListener?.('devicechange', this.soundChanged);
  }

  // The camera itself slows down too: its own circle and the sending both cost.
  #eased() {
    const { fps } = this.#easing;
    void this.#devices.cam.raw?.applyConstraints(cameraAt(fps)).catch(() => {});
    this.shown(!this.#hidden);
  }

  #networkChanged = () => this.#peers.networkChanged();

  // ---- the seat ----

  #roomMoved() {
    const { is } = this.#room.status.get();
    this.#roomOpen = is === 'here';
    if (is === 'ended') this.#end();
    if (is !== 'here') return;
    this.#catchingUp = true;
    const me = this.#room.me.get();
    if (me === this.#me) return;
    // Someone new to the room: the seat and the connections were the old one's.
    this.#peers.clear();
    this.#seat = null;
    this.#me = me;
  }

  #ask() {
    this.#stage = 'asked';
    if (!this.#roomOpen) return; // asked again when it's back
    const { mic, cam } = this.#wanted;
    this.#room.send({ t: 'call.join', mic, cam: cam && this.#devices.cam.live, video: cam });
  }

  #refused(why: string) {
    if (this.#stage !== 'asked') return;
    this.#end();
    this.#say(why);
  }

  #seats(seats: readonly CallSeat[]) {
    this.#seated.set(seats);
    const first = this.#catchingUp;
    this.#catchingUp = false;
    const mine = seats.find((s) => s.id === this.#me);
    if (this.#stage === 'out') {
      // Left while the room was away: it still holds the seat.
      if (mine && first) this.#room.send({ t: 'call.leave' });
      return;
    }
    if (!mine) {
      if (first)
        this.#ask(); // the room forgot, or never heard
      else if (this.#stage === 'in') this.#end(); // calls were turned off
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
    this.#peers.seat(seats, mine, first);
    this.#tell();
    this.#draw();
  }

  /** Says how this person's mic and camera are, if the room has it differently. */
  #tell() {
    if (this.#stage !== 'in' || !this.#roomOpen || !this.#seat) return;
    const { mic, cam } = this.#devices;
    // Still opening: not worth saying it's off for that moment.
    const now = { mic: mic.live || (this.#wanted.mic && mic.opening), cam: cam.live };
    for (const what of ['mic', 'cam'] as const) {
      const on = now[what];
      if (on === this.#seat[what]) continue;
      this.#seat = { ...this.#seat, [what]: on };
      this.#room.send({ t: 'call.set', what, on, ...(on && this.#pressed[what] ? { own: true } : {}) });
      if (on) delete this.#pressed[what];
    }
  }

  #end() {
    this.#stage = 'out';
    this.#sat = false;
    this.#visit++;
    this.#seat = null;
    this.#wanted = { mic: false, cam: false };
    this.#pressed = {};
    this.#talking = false;
    this.#peers.clear();
    this.#easing.reset();
    void this.#devices.mic.set(false);
    void this.#devices.cam.set(false);
    this.#draw();
  }

  // ---- mic and camera ----

  async #press(what: CallDevice, on: boolean): Promise<boolean> {
    if (this.#stage === 'out') return false;
    const visit = this.#visit;
    const device = this.#devices[what];
    this.#wanted[what] = on;
    if (on) {
      this.#pressed[what] = true;
      if (this.#seat) this.#seat = { ...this.#seat, [OFF_BY[what]]: undefined };
      this.#say('');
    } else delete this.#pressed[what];
    const isOn = await device.set(on);
    if (visit !== this.#visit) return false;
    if (this.#wanted[what] && !isOn) {
      this.#wanted[what] = false;
      this.#say(device.error);
    }
    this.#tell();
    this.#draw();
    return isOn;
  }

  #turnedOff(what: CallDevice, by: string) {
    if (this.#stage === 'out' || !this.#seat) return;
    const was = this.#wanted[what];
    this.#wanted[what] = false;
    if (what === 'mic') this.#talking = false;
    this.#seat = { ...this.#seat, [what]: false, [OFF_BY[what]]: by };
    void this.#devices[what].set(false);
    this.#draw();
    if (was) this.#opts.onTurnedOff?.(what, by);
  }

  /** The mic or the camera opened, closed, or was taken away. */
  #moved() {
    this.#peers.sendTracks();
    if (this.#stage === 'in') {
      for (const what of ['mic', 'cam'] as const) {
        const device = this.#devices[what];
        if (!this.#wanted[what] || device.track || device.opening || !device.error) continue;
        // Taken away, and it couldn't be opened again.
        this.#wanted[what] = false;
        this.#say(device.error);
      }
      this.#tell();
    }
    this.#draw();
  }

  // ---- drawing ----

  #say(error: string) {
    this.#self.update((self) => ({ ...self, error }));
    this.#draw();
  }

  #draw() {
    const { mic, cam } = this.#devices;
    const { track } = cam;
    if (this.#video?.track !== track) this.#video = track ? { track, stream: new MediaStream([track]) } : null;
    this.#self.update((self) => ({
      ...self,
      inCall: this.#sat,
      busy: this.#stage !== 'out' && (!this.#sat || mic.opening || cam.opening),
      mic: this.#wanted.mic && mic.live,
      cam: this.#wanted.cam && Boolean(track),
      micOffBy: this.#seat?.micOffBy ?? null,
      camOffBy: this.#seat?.camOffBy ?? null,
      talking: this.#talking && mic.live,
      video: this.#video?.stream ?? null,
    }));
  }
}
