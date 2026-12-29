import { type Driver, type DriverState, type FollowLimits, VIDEO } from '../index.ts';

/** The made-up time a player lives in. */
interface Clock {
  readonly now: number;
  in(ms: number, run: () => void): unknown;
}

/** A player with film in it. */
export class FakePlayer implements Driver {
  limits: FollowLimits = VIDEO;
  length: number | null = null;
  jumps = 0;
  stops = 0;
  why?: DriverState['why'];
  readonly world: Clock;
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
  /** It was sent somewhere, and has shown nothing from there yet. */
  #sent = false;

  /** `restMs`: after its first picture, until film from further on is there too. */
  constructor(world: Clock, jumpMs = 120, startMs = 40, readyIn = 300, restMs = 0) {
    this.world = world;
    this.#jumpMs = jumpMs;
    this.#startMs = startMs;
    this.#since = world.now;
    const load = (to: number) => {
      this.#catchUp();
      this.#loaded = to;
    };
    if (restMs) world.in(readyIn, () => load(this.#at + 0.6));
    world.in(readyIn + restMs, () => load(Number.POSITIVE_INFINITY));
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
    if (this.#seekEnds === null) {
      this.#since = now;
      if (this.#loaded > this.#at) this.#sent = false;
    }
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
      // As a browser has it: also while film is fetched there.
      seeking: this.#sent,
      ready: this.#loaded > this.#at + 0.05 && !this.#sent,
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
    this.#sent = true;
    this.#seekEnds = this.world.now + this.#jumpMs;
  }
  setRate(rate: number) {
    this.#catchUp();
    this.#speed = rate;
  }
  /** Whatever time `run` takes isn't there for the film. */
  asleep(run: () => void) {
    this.#catchUp();
    run();
    this.#since = this.world.now;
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
