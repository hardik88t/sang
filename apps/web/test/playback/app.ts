// The Android app's own player, made up: the page only hears of it over the bridge, a moment later.
import type { PlayerLook, PlayerState, PlayerWords } from '@sang/bridge';
import type { NativePlayer } from '@sang/bridge/web';
import { FakePlayer, type World } from '@sang/sync/testing';

export const BRIDGE_MS = 8;
export const track = (n: number, codec: string, more = {}) => ({ n, codec, plays: true, usual: n === 1, ...more });
export const LOOK: PlayerLook = {
  length: 3600,
  picture: { codec: 'video/avc', w: 1920, h: 800, hdr: false, plays: true },
  sounds: [
    { ...track(1, 'audio/ac3', { language: 'hi' }), channels: 6 },
    { ...track(2, 'audio/vnd.dts.hd', { language: 'en', plays: false }), channels: 8 },
    { ...track(3, 'audio/ac3', { language: 'en', title: 'Commentary' }), channels: 2 },
  ],
  captions: [],
};

/** The phone's side: what it's asked arrives a little later, and so does what it says. */
export class App implements NativePlayer {
  readonly world: World;
  film: FakePlayer | null = null;
  /** What is open, and how. */
  asked: string[] = [];
  opened: Parameters<NativePlayer['open']>[0] | null = null;
  /** Its film never comes. */
  stuck = false;
  /** After a jump its sound starts this much later, and the film with it. A list: each time the next of them. */
  late: number[] = [];
  /** It goes this much faster for a second, and then slower: part of its speed. It doesn't know. */
  wavers = 0;
  #rate = 1;
  #states = new Set<(state: PlayerState) => void>();
  #words = new Set<(words: PlayerWords) => void>();
  #last = '';
  #was = 0;
  constructor(world: World) {
    this.world = world;
    this.#watch();
  }
  #hears(what: string, run: () => void) {
    this.asked.push(what);
    this.world.in(BRIDGE_MS, () => {
      run();
      this.say();
    });
  }
  /** Changes are told at once, and the place once a second. */
  #watch() {
    this.world.in(10, () => {
      const p = this.film;
      if (p) {
        const { ready, seeking, ended } = p.read();
        const rate = this.#rate;
        if (this.wavers) p.setRate(rate * (1 + (Math.floor(this.world.now / 1000) % 2 ? this.wavers : -this.wavers)));
        const now = JSON.stringify([
          ready,
          seeking,
          ended,
          rate,
          p.time > this.#was,
          Math.floor(this.world.now / 1000),
        ]);
        if (now !== this.#last) this.say();
        this.#last = now;
        this.#was = p.time;
      }
      this.#watch();
    });
  }
  say(more: Partial<PlayerState> = {}) {
    if (!this.film || !this.opened) return;
    const { time, ready, seeking, ended } = this.film.read();
    const state: PlayerState = {
      turn: this.opened.turn,
      state: ended ? 'ended' : ready ? 'ready' : 'loading',
      playing: time > this.#was,
      seeking,
      at: time,
      atWall: this.world.now,
      rate: this.#rate,
      length: 3600,
      loaded: [[time, time + 30]],
      w: 1920,
      h: 800,
      ...more,
    };
    this.world.in(BRIDGE_MS, () => {
      for (const hear of this.#states) hear(state);
    });
  }
  read(words: Omit<PlayerWords, 'turn'>) {
    for (const hear of this.#words) hear({ turn: this.opened?.turn ?? 0, ...words });
  }

  look = async () => LOOK;
  open(film: Parameters<NativePlayer['open']>[0]) {
    this.#hears(`open ${film.url}`, () => {
      this.opened = film;
      this.film = new FakePlayer(this.world, 350, 60, this.stuck ? 1e9 : 400);
      this.film.length = 3600;
      if (film.at) this.#jump(film.at);
      this.#speed(film.rate);
      this.#was = film.at;
    });
  }
  play = () => this.#hears('play', () => this.film?.play());
  pause = () => this.#hears('pause', () => this.film?.pause());
  seek = (to: number) => this.#hears(`seek ${to}`, () => this.#jump(to));
  #jump(to: number) {
    this.film?.seek(to);
    const late = this.late.shift();
    if (late === undefined) return;
    this.late.push(late);
    this.film?.stall(350 + late, true);
  }
  rate = (rate: number) => this.#hears(`rate ${rate}`, () => this.#speed(rate));
  #speed(rate: number) {
    this.#rate = rate;
    this.film?.setRate(rate);
  }
  sound: NativePlayer['sound'] = (to) => void this.asked.push(`sound ${JSON.stringify(to)}`);
  captions: NativePlayer['captions'] = (to) => void this.asked.push(`captions ${JSON.stringify(to)}`);
  place() {}
  picture = () => Promise.reject(new Error('Only a page draws it'));
  close() {
    this.asked.push('close');
    this.film = this.opened = null;
  }
  onState(listener: (state: PlayerState) => void) {
    this.#states.add(listener);
    return () => this.#states.delete(listener);
  }
  onWords(listener: (words: PlayerWords) => void) {
    this.#words.add(listener);
    return () => this.#words.delete(listener);
  }
}
