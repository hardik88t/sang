// A made-up world to test a room in: one clock that only moves when told, devices
// whose own clocks are wrong, networks that are slow, uneven or cut, and players
// that take time to jump and to load.
import { createEngine, createPlayback, createPlaybackClient, readToRoom, VIDEO, type Driver, type DriverState, type Effect, type Film, type FollowLimits, type Item, type Playback, type SavedPlayback, type ToDevice, type ToRoom } from '../src';

declare const structuredClone: <T>(v: T) => T;

interface Job { at: number; n: number; fn: () => void }

export class World {
  now = 0;
  private jobs: Job[] = [];
  private n = 0;
  private seed = 7;

  random = () => { this.seed = (this.seed * 1103515245 + 12345) % 2147483648; return this.seed / 2147483648; };
  in(ms: number, fn: () => void): Job {
    const job = { at: this.now + Math.max(0, ms), n: this.n++, fn };
    this.jobs.push(job);
    return job;
  }
  cancel(job: unknown) { this.jobs = this.jobs.filter((j) => j !== job); }
  run(ms: number, each?: () => void) {
    const end = this.now + ms;
    for (;;) {
      const job = this.jobs.filter((j) => j.at <= end).sort((a, b) => a.at - b.at || a.n - b.n)[0];
      if (!job) break;
      this.cancel(job);
      this.now = Math.max(this.now, job.at);
      job.fn();
      each?.();
    }
    this.now = end;
  }
}

export interface Net { up: number; down: number; jitter: number }
export const NEAR: Net = { up: 15, down: 15, jitter: 5 };
export const FAR: Net = { up: 140, down: 90, jitter: 40 };

/** A player with film in it. */
export class FakePlayer implements Driver {
  limits: FollowLimits = VIDEO;
  length: number | null = null;
  jumps = 0;
  stops = 0;
  rates: number[] = [];
  why?: DriverState['why'];
  /** Loaded up to here. A stall is a small number. */
  loaded = Infinity;
  private at = 0;
  private since: number;
  private wants = false;
  private speed = 1;
  private seekEnds: number | null = null;
  private startsAt = 0;

  constructor(private world: World, public jumpMs = 120, public startMs = 40, readyIn = 300) {
    this.since = world.now;
    this.loaded = -1;
    world.in(readyIn, () => { this.catchUp(); this.loaded = Infinity; });
  }
  private catchUp() {
    const now = this.world.now;
    if (this.seekEnds !== null && now >= this.seekEnds) { this.since = Math.max(this.seekEnds, this.startsAt); this.seekEnds = null; }
    if (this.wants && this.seekEnds === null && this.loaded > this.at) {
      const from = Math.max(this.since, this.startsAt);
      if (now > from) this.at = Math.min(this.length ?? Infinity, this.loaded, this.at + ((now - from) / 1000) * this.speed);
    }
    if (this.seekEnds === null) this.since = now;
  }
  get time() { this.catchUp(); return this.at; }
  get paused() { return !this.wants; }
  read(): DriverState {
    this.catchUp();
    const has = this.loaded > this.at + 0.05;
    return {
      time: this.at, paused: !this.wants, seeking: this.seekEnds !== null, ready: has && this.seekEnds === null, rate: this.speed,
      ended: this.length !== null && this.at >= this.length, length: this.length, loadedAt: (at) => this.loaded > at + 0.5,
      ...(this.why ? { why: this.why } : {}),
    };
  }
  play() { this.catchUp(); if (this.wants || this.why === 'tap') return; this.wants = true; this.startsAt = this.world.now + this.startMs; }
  pause() { this.catchUp(); if (this.wants) this.stops++; this.wants = false; }
  seek(to: number) { this.catchUp(); this.jumps++; this.at = to; this.seekEnds = this.world.now + this.jumpMs; }
  setRate(rate: number) { this.catchUp(); this.speed = rate; this.rates.push(rate); }
  /** Nothing to show for a while. */
  stall(ms: number, moreLoaded = false) {
    this.catchUp();
    const at = this.at;
    this.loaded = moreLoaded ? this.loaded : at;
    if (moreLoaded) this.startsAt = this.world.now + ms;
    this.world.in(ms, () => { this.catchUp(); this.loaded = Infinity; this.since = this.world.now; });
  }
}

export class TestRoom {
  playback: Playback = createPlayback();
  said: string[] = [];
  opens: Array<{ id: number; item: Item }> = [];
  devices = new Map<string, Device>();
  saved: SavedPlayback | null = null;
  /** How long opening a video takes, by key. */
  openMs = (_key: string) => 50;
  film = (item: Item): Film | string => ({ key: item.key, title: item.title, length: 3600 });
  private alarm: unknown = null;
  /** Whoever's connection broke has this long to come back. */
  holdMs = 30_000;

  constructor(public world: World) {}

  do(effects: Effect[]) {
    for (const e of effects) {
      if (e.do === 'send') {
        for (const d of this.devices.values()) if (e.to === 'all' || e.to === d.id) d.deliver(e.msg);
      } else if (e.do === 'say') this.said.push(e.text);
      else if (e.do === 'save') this.saved = structuredClone(this.playback.saved());
      else {
        this.opens.push(e);
        this.world.in(this.openMs(e.item.key), () => {
          const got = this.film(e.item);
          this.do(typeof got === 'string' ? this.playback.openFailed(e.id, got, this.world.now) : this.playback.opened(e.id, got, this.world.now));
        });
      }
    }
    if (this.alarm) this.world.cancel(this.alarm);
    const at = this.playback.nextWake(this.world.now);
    this.alarm = at === null ? null : this.world.in(at - this.world.now, () => this.do(this.playback.wake(this.world.now)));
  }
  /** The room is put away and brought back, as a server does with a quiet one. */
  sleepAndWake() {
    this.playback = createPlayback(structuredClone(this.saved));
    this.do(this.playback.returned([...this.devices.values()].filter((d) => d.up).map((d) => d.id), this.world.now));
  }
  view() { return this.playback.view(this.world.now); }
}

export class Device {
  up = false;
  refused: string[] = [];
  player: FakePlayer | null = null;
  client;
  engine;
  private sentTo = 0;
  private heardTo = 0;
  private filmTurn = -1;
  makePlayer = () => new FakePlayer(this.world);

  constructor(public room: TestRoom, public id: string, public net: Net = NEAR, public skew = 0, public plays = true, public person = id) {
    const { world } = room;
    const local = () => world.now + this.skew;
    this.client = createPlaybackClient({
      send: (msg) => this.send(msg),
      local,
      changed: () => this.changed(),
      refused: (why) => this.refused.push(why),
    });
    this.engine = createEngine({ client: this.client, local, setTimer: (fn, ms) => world.in(ms, fn), clearTimer: (j) => world.cancel(j) });
    const beat = () => {
      if (this.up) this.client.tick();
      world.in(1_000, beat);
    };
    beat();
  }
  private get world() { return this.room.world; }
  private delay(ms: number) { return ms + this.world.random() * this.net.jitter; }

  private send(msg: ToRoom): boolean {
    if (!this.up) return false;
    // In order, as a socket has it.
    this.sentTo = Math.max(this.sentTo, this.world.now + this.delay(this.net.up));
    const line = this.line;
    this.world.in(this.sentTo - this.world.now, () => {
      if (line !== this.line || !this.up) return;
      const read = readToRoom(JSON.parse(JSON.stringify(msg)));
      if (!read) throw new Error(`The room can’t read ${JSON.stringify(msg)}`);
      this.room.do(this.room.playback.message(this.id, read, this.world.now));
    });
    return true;
  }
  private line = 0;
  deliver(msg: ToDevice) {
    if (!this.up) return;
    const text = JSON.stringify(msg);
    this.heardTo = Math.max(this.heardTo, this.world.now + this.delay(this.net.down));
    const line = this.line;
    this.world.in(this.heardTo - this.world.now, () => { if (line === this.line && this.up) this.client.receive(JSON.parse(text)); });
  }
  private changed() {
    const film = this.client.film();
    const v = this.client.view();
    if (this.plays && v && v.turn !== this.filmTurn && (film || v.turn >= 0)) {
      if (!film && this.client.view()?.turn !== undefined && v.turn > 0 && this.room.playback.film() && !film) return;
      this.filmTurn = v.turn;
      this.player = film ? this.makePlayer() : null;
      if (this.player) this.player.length = film!.length ?? 3600;
      this.engine.use(this.player, v.turn);
    } else this.engine?.look();
  }

  come() {
    const { room } = this;
    this.up = true;
    this.line += 1;
    room.devices.set(this.id, this);
    room.do(room.playback.join({ id: this.id, name: this.id, person: this.person, plays: this.plays }, this.world.now));
    for (const m of room.playback.hello(this.world.now)) this.deliver(m);
    this.client.connected();
    return this;
  }
  /** The connection breaks. */
  cut() {
    this.up = false;
    this.line += 1;
    this.client.disconnected();
    const { room, world, line } = this;
    room.do(room.playback.away(this.id, world.now));
    world.in(room.holdMs, () => {
      if (this.line !== line) return;
      room.devices.delete(this.id);
      room.do(room.playback.gone(this.id, world.now));
    });
  }
  leave() {
    this.up = false;
    this.room.devices.delete(this.id);
    this.room.do(this.room.playback.leave(this.id, this.world.now));
  }
  put(key = 'yt:film', extra: { play?: boolean; pos?: number } = {}) { this.client.ask({ do: 'put', item: { key, title: key }, play: true, ...extra }); }
}

/** How far apart the pictures are, in seconds. */
export const apart = (...ds: Device[]) => {
  const at = ds.map((d) => d.player!.time);
  return Math.max(...at) - Math.min(...at);
};
