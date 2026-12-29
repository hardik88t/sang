// A made-up world to test a room in: one clock that only moves when told, the real room and the real page's
// side, devices whose own clocks are wrong, networks that are slow, uneven or cut, and players that take time
// to jump and to load.
import { FakeTimers, type Timers } from '@sang/kit';
import type { Asks, Item, OpenedFilm, PlaybackOut, PlaybackState, QueueOut } from '@sang/protocol';
import { type Caller, type MakePart, type Member, RoomCore, SITE_RULES } from '@sang/room';
import { type ConnectionEvents, RoomClient } from '@sang/room-client';
import {
  connectPlayback,
  createEngine,
  createPlaybackClient,
  type Driver,
  type DriverState,
  type FollowLimits,
  makePlayback,
  type PlaybackRoom,
  VIDEO,
} from '../src/index.ts';

declare const structuredClone: <T>(v: T) => T;

/** What is there, or the test is wrong. */
export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Nothing there');
  return value;
}

export class World {
  readonly timers = new FakeTimers();
  #seed = 7;

  get now() {
    return this.timers.now();
  }
  random = () => {
    this.#seed = (this.#seed * 1103515245 + 12345) % 2147483648;
    return this.#seed / 2147483648;
  };
  run(ms: number) {
    this.timers.advance(ms);
  }
  in = (ms: number, run: () => void) => this.timers.after(ms, run);
}

export interface Net {
  up: number;
  down: number;
  jitter: number;
}
export const NEAR: Net = { up: 15, down: 15, jitter: 5 };
export const FAR: Net = { up: 140, down: 90, jitter: 40 };

/** A player with film in it. */
export class FakePlayer implements Driver {
  limits: FollowLimits = VIDEO;
  length: number | null = null;
  jumps = 0;
  stops = 0;
  why?: DriverState['why'];
  readonly world: World;
  readonly #jumpMs: number;
  readonly #startMs: number;
  /** Loaded up to here. A stall is a small number. */
  #loaded = -1;
  #at = 0;
  #since: number;
  #wants = false;
  #speed = 1;
  #seekEnds: number | null = null;
  #startsAt = 0;

  constructor(world: World, jumpMs = 120, startMs = 40, readyIn = 300) {
    this.world = world;
    this.#jumpMs = jumpMs;
    this.#startMs = startMs;
    this.#since = world.now;
    world.in(readyIn, () => {
      this.#catchUp();
      this.#loaded = Number.POSITIVE_INFINITY;
    });
  }
  #catchUp() {
    const { now } = this.world;
    if (this.#seekEnds !== null && now >= this.#seekEnds) {
      this.#since = Math.max(this.#seekEnds, this.#startsAt);
      this.#seekEnds = null;
    }
    if (this.#wants && this.#seekEnds === null && this.#loaded > this.#at) {
      const from = Math.max(this.#since, this.#startsAt);
      const end = Math.min(this.length ?? Number.POSITIVE_INFINITY, this.#loaded);
      if (now > from) this.#at = Math.min(end, this.#at + ((now - from) / 1000) * this.#speed);
    }
    if (this.#seekEnds === null) this.#since = now;
  }
  get time() {
    this.#catchUp();
    return this.#at;
  }
  get paused() {
    return !this.#wants;
  }
  read(): DriverState {
    this.#catchUp();
    return {
      time: this.#at,
      paused: !this.#wants,
      seeking: this.#seekEnds !== null,
      ready: this.#loaded > this.#at + 0.05 && this.#seekEnds === null,
      rate: this.#speed,
      ended: this.length !== null && this.#at >= this.length,
      length: this.length,
      loadedAt: (at) => this.#loaded > at + 0.5,
      ...(this.why ? { why: this.why } : {}),
    };
  }
  play() {
    this.#catchUp();
    if (this.#wants || this.why === 'tap') return;
    this.#wants = true;
    this.#startsAt = this.world.now + this.#startMs;
  }
  pause() {
    this.#catchUp();
    if (this.#wants) this.stops++;
    this.#wants = false;
  }
  seek(to: number) {
    this.#catchUp();
    this.jumps++;
    this.#at = to;
    this.#seekEnds = this.world.now + this.#jumpMs;
  }
  setRate(rate: number) {
    this.#catchUp();
    this.#speed = rate;
  }
  /** Nothing to show for a while. */
  stall(ms: number, moreLoaded = false) {
    this.#catchUp();
    if (moreLoaded) this.#startsAt = this.world.now + ms;
    else this.#loaded = this.#at;
    this.world.in(ms, () => {
      this.#catchUp();
      this.#loaded = Number.POSITIVE_INFINITY;
      this.#since = this.world.now;
    });
  }
}

/** An answer that comes when the made-up clock says so. A real promise would need the test to wait. */
const later = <T>(world: World, ms: number, value: T) =>
  // biome-ignore lint/suspicious/noThenProperty: it stands in for a promise
  ({ then: (ok?: (value: T) => void) => void world.in(ms, () => ok?.(value)) }) as unknown as Promise<T>;

interface Line {
  caller: Caller;
  device: Device;
  events: ConnectionEvents;
}

/** The server's side: the real room, on the made-up clock. */
export class House {
  readonly world: World;
  /** Put to sleep after every step. */
  readonly sleepy: boolean;
  said: string[] = [];
  opens: string[] = [];
  places: Asks['progress.save']['in'][] = [];
  errors: unknown[] = [];
  lines = new Map<string, Line>();
  sockets = 0;
  /** How long opening a film takes, by key. */
  openMs = (_key: string) => 50;
  film = (item: Item): Omit<Extract<OpenedFilm, { ok: true }>, 'ok'> | string => ({
    ...item,
    kind: 'film',
    length: 3600,
  });
  #store = new Map<string, unknown>();
  #opening = new Map<string, number>();
  #core: RoomCore;
  #stopWake: (() => void) | null = null;
  #ids = 0;

  constructor(world: World, sleepy = false) {
    this.world = world;
    this.sleepy = sleepy;
    this.#core = this.#start();
  }
  get core() {
    return this.#core;
  }

  #start(): RoomCore {
    const mine = () => made === undefined || this.#core === made;
    const chat: MakePart = () => ({
      name: 'chat',
      accepts: {},
      restore() {},
      snapshot: () => null,
      message() {},
      said: (text) => {
        if (mine()) this.said.push(text);
      },
    });
    let made: RoomCore | undefined;
    made = new RoomCore({
      config: { id: 'test', name: 'Test', site: SITE_RULES, own: {}, maxPeople: null },
      parts: [makePlayback, chat],
      saved: (key) => structuredClone(this.#store.get(key)),
      callers: [...this.lines.values()].map((l) => l.caller),
      ports: {
        now: () => this.world.now,
        send: (socket, frame) => {
          const line = this.lines.get(socket);
          if (mine()) line?.device.arrive(socket, () => line.events.heard(frame));
        },
        close: (socket, code) => {
          const line = this.lines.get(socket);
          this.lines.delete(socket);
          line?.device.arrive(socket, () => line.events.closed(code));
        },
        lastHeard: () => null,
        save: (key, value) => {
          if (mine()) this.#store.set(key, structuredClone(value));
        },
        wakeAt: (time) => {
          if (!mine()) return;
          this.#stopWake?.();
          this.#stopWake =
            time === null ? null : this.world.in(time - this.world.now, () => this.step((c) => c.wake()));
        },
        ask: (kind, input) => this.#answer(kind, input) as never,
        report: (error) => void this.errors.push(error),
        id: () => `id${++this.#ids}`,
      },
    });
    return made;
  }
  #answer(kind: keyof Asks, input: unknown) {
    if (kind === 'progress.save') {
      this.places.push(input as Asks['progress.save']['in']);
      return later(this.world, 5, undefined);
    }
    const { key, title = '' } = input as Asks['film.open']['in'];
    // Asked again after a sleep: the answer comes when it would have.
    const at = this.#opening.get(key) ?? this.world.now + this.openMs(key);
    if (!this.#opening.has(key)) this.opens.push(key);
    this.#opening.set(key, at);
    this.world.in(at - this.world.now + 1, () => this.#opening.delete(key));
    const got = this.film({ key, title });
    return later(
      this.world,
      at - this.world.now,
      typeof got === 'string' ? { ok: false, text: got } : { ok: true, ...got },
    );
  }

  /** The room is put away and made again from what it stored. */
  sleep() {
    this.#core = this.#start();
  }
  step(act: (core: RoomCore) => void) {
    act(this.#core);
    if (this.sleepy) this.sleep();
  }

  #greet() {
    const part = this.#core.part<ReturnType<typeof makePlayback>>('playback');
    return must(part.greet)({} as Member) as (PlaybackOut | QueueOut)[];
  }
  view = () => must(this.#greet().find((m) => m.t === 'pb.state')) as PlaybackState;
  on = () => must(this.#greet().find((m) => m.t === 'pb.film')).film;
  queue = () => must(this.#greet().find((m) => m.t === 'q.state'));
  position = () => this.#core.part<PlaybackRoom>('playback').onNow()?.at ?? 0;
}

/** A page in the room: the real client over a made-up network, with a made-up player. */
export class Device {
  readonly house: House;
  readonly name: string;
  net: Net;
  refused: string[] = [];
  player: FakePlayer | null = null;
  readonly room: RoomClient;
  readonly client;
  readonly engine;
  makePlayer = () => new FakePlayer(this.house.world);
  #network = true;
  #socket = '';
  #sentTo = 0;
  #heardTo = 0;
  #turn = -1;

  constructor(house: House, name: string, net: Net = NEAR, skew = 0, companion = false) {
    this.house = house;
    this.name = name;
    this.net = net;
    const { world } = house;
    const timers: Timers = { now: () => world.now + skew, after: world.timers.after };
    this.room = new RoomClient({
      timers: world.timers,
      companion,
      device: `${name} ${companion}`,
      random: world.random,
      connect: (events) => this.#connect(events),
    });
    this.client = createPlaybackClient({
      send: (m) => this.room.send(m),
      local: timers.now,
      changed: () => this.#changed(),
      refused: (why) => this.refused.push(why),
    });
    this.engine = createEngine({ client: this.client, timers });
    connectPlayback(this.room, this.client, timers);
  }
  get id() {
    return this.room.me.get() ?? '';
  }
  /** Its player. There has to be one. */
  get film(): FakePlayer {
    return must(this.player);
  }

  // ---- The network ----

  #later(at: 'up' | 'down', run: () => void) {
    const { world } = this.house;
    const wait = this.net[at] + world.random() * this.net.jitter;
    // In order, as a socket has it.
    const when = Math.max(at === 'up' ? this.#sentTo : this.#heardTo, world.now + wait);
    if (at === 'up') this.#sentTo = when;
    else this.#heardTo = when;
    world.in(when - world.now, run);
  }
  arrive(socket: string, run: () => void) {
    this.#later('down', () => {
      if (this.#socket === socket && this.#network) run();
    });
  }
  #connect(events: ConnectionEvents) {
    const { house } = this;
    const socket = `s${++house.sockets}`;
    this.#socket = socket;
    const caller = { socket, account: this.name, name: this.name, at: house.world.now };
    const say = (run: (core: RoomCore) => void) =>
      this.#later('up', () => {
        if (this.#network && house.lines.has(socket)) house.step(run);
      });
    if (!this.#network) house.world.in(20, () => events.closed(1006));
    else
      this.#later('up', () => {
        house.lines.set(socket, { caller, device: this, events });
        house.step((core) => core.open(caller));
        this.arrive(socket, () => events.opened());
      });
    return {
      send: (frame: string) => {
        if (frame === 'ping') this.#later('up', () => this.arrive(socket, () => events.heard('pong')));
        else say((core) => core.heard(socket, frame));
      },
      close: (code: number) =>
        say((core) => {
          house.lines.delete(socket);
          core.closed(socket, code);
        }),
    };
  }

  // ---- What a person does ----

  come() {
    this.room.join();
    return this;
  }
  /** The connection breaks, and there is no network until `back`. */
  cut() {
    this.#network = false;
    const line = this.house.lines.get(this.#socket);
    const socket = this.#socket;
    this.house.lines.delete(socket);
    line?.events.closed(1006);
    this.house.step((core) => core.closed(socket, 1006));
  }
  back() {
    this.#network = true;
    this.room.poke();
  }
  leave() {
    this.room.leave();
  }
  put(key = 'yt:film', extra: { play?: boolean; pos?: number } = {}) {
    this.client.ask({ do: 'put', item: { key, title: key }, play: true, ...extra });
  }

  #changed() {
    const film = this.client.film();
    const turn = this.client.view()?.turn;
    if (!this.engine) return;
    if (turn !== undefined && turn !== this.#turn && (film || turn > 0)) {
      this.#turn = film || this.house.on() === null ? turn : this.#turn;
      this.player = film ? this.makePlayer() : null;
      if (this.player) this.player.length = film?.length ?? 3600;
      this.engine.use(this.player, turn);
    } else this.engine.look();
  }
}

/** How far apart the pictures are, in seconds. */
export const apart = (...ds: Device[]) => {
  const at = ds.map((d) => must(d.player).time);
  return Math.max(...at) - Math.min(...at);
};
/** The furthest apart they get over a while. */
export const worst = (world: World, ms: number, ...ds: Device[]) => {
  let most = 0;
  for (let t = 0; t < ms; t += 50) {
    world.run(50);
    most = Math.max(most, apart(...ds));
  }
  return most;
};
