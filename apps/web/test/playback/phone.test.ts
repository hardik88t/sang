// The app's own player, on a made-up phone: the page only hears of it over the bridge, a moment later, and has to
// keep it in the room's time all the same.
import type { PlayerLook, PlayerState, PlayerWords } from '@sang/bridge';
import type { NativePlayer } from '@sang/bridge/web';
import { Device, FakePlayer, House, must, NEAR, World, worst } from '@sang/sync/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captionsIn } from '../../src/features/playback/player/inside/captions.ts';
import type { Plan } from '../../src/features/playback/player/inside/plan.ts';
import { isForApp } from '../../src/features/playback/player/inside/suit.ts';
import { createPhoneScreen, type PhoneScreen } from '../../src/features/playback/player/phone.ts';
import type { Reason } from '../../src/features/playback/player/reasons.ts';

const BRIDGE_MS = 8;
const track = (n: number, codec: string, more = {}) => ({ n, codec, plays: true, usual: n === 1, ...more });
const LOOK: PlayerLook = {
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
class App implements NativePlayer {
  readonly world: World;
  film: FakePlayer | null = null;
  /** What is open, and how. */
  asked: string[] = [];
  opened: Parameters<NativePlayer['open']>[0] | null = null;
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
        const { ready, seeking, ended, rate } = p.read();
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
    const { time, ready, seeking, ended, rate } = this.film.read();
    const state: PlayerState = {
      turn: this.opened.turn,
      state: ended ? 'ended' : ready ? 'ready' : 'loading',
      playing: time > this.#was,
      seeking,
      at: time,
      atWall: this.world.now,
      rate,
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
      this.film = new FakePlayer(this.world, 350, 60, 400);
      this.film.length = 3600;
      if (film.at) this.film.seek(film.at);
      this.film.setRate(film.rate);
      this.#was = film.at;
    });
  }
  play = () => this.#hears('play', () => this.film?.play());
  pause = () => this.#hears('pause', () => this.film?.pause());
  seek = (to: number) => this.#hears(`seek ${to}`, () => this.film?.seek(to));
  rate = (rate: number) => this.#hears(`rate ${rate}`, () => this.film?.setRate(rate));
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

beforeEach(() => vi.stubGlobal('location', { href: 'https://sang.test/r/night' }));
afterEach(() => vi.unstubAllGlobals());
/** What promises still have to do. */
const settled = () => new Promise((done) => setTimeout(done));

function setup(world = new World()) {
  const app = new App(world);
  const failed: Reason[] = [];
  const words: PlayerWords[] = [];
  let answer = { status: 206, ok: true };
  let next: string | null = null;
  const make = (changed = () => {}) =>
    createPhoneScreen(app, {
      hooks: { changed, failed: (why) => failed.push(why), outside() {}, renew: async () => next },
      words: (said) => words.push(said),
      seen: (on) => app.asked.push(on ? 'seen' : 'unseen'),
      timers: world.timers,
      wall: () => world.now,
      ask: { fetch: async () => ({ ...answer, text: async () => '' }), online: () => true },
    });
  return {
    world,
    app,
    failed,
    words,
    make,
    asks: (kind: string) => app.asked.filter((one) => one.startsWith(kind)),
    site(status: number, address: string | null = null) {
      answer = { status, ok: status < 400 };
      next = address;
    },
  };
}
const FILM = { url: '/film/night.mkv', look: LOOK, at: 0 };

describe('in a room', () => {
  /** Ravi's phone plays in the app, Asha's browser by itself. */
  function room() {
    const world = new World();
    const { app, make } = setup(world);
    const house = new House(world);
    const [asha, ravi] = [new Device(house, 'Asha', NEAR), new Device(house, 'Ravi', NEAR)];
    ravi.makePlayer = () => {
      const screen = make(() => ravi.engine.look());
      screen.load(FILM);
      return Object.defineProperty(screen, 'time', { get: () => app.film?.time ?? 0 }) as unknown as FakePlayer;
    };
    for (const one of [asha, ravi]) one.come();
    world.run(1_000);
    asha.put();
    world.run(3_000);
    return { world, app, house, asha, ravi };
  }

  it('starts with the others, and stays with them', () => {
    const { world, app, house, asha, ravi } = room();
    expect(house.view().running).toBe(true);
    world.run(3_000);
    expect(worst(world, 20_000, asha, ravi)).toBeLessThan(0.08);
    expect(must(app.film).jumps).toBe(0);
  });

  it('jumps with them, changes speed with them, and pauses on the same picture', () => {
    const { world, asha, ravi } = room();
    asha.client.press({ do: 'seek', to: 1_200 });
    world.run(5_000);
    expect(ravi.film.time).toBeGreaterThan(1_200);
    expect(worst(world, 5_000, asha, ravi)).toBeLessThan(0.08);
    asha.client.press({ do: 'rate', rate: 1.5 });
    world.run(5_000);
    expect(worst(world, 5_000, asha, ravi)).toBeLessThan(0.1);
    asha.client.press({ do: 'pause' });
    world.run(2_000);
    // Each of them may be off by half of this.
    expect(Math.abs(asha.film.time - ravi.film.time)).toBeLessThan(0.09);
  });
});

describe('what the page knows of it', () => {
  function playing() {
    const s = setup();
    const screen = s.make();
    screen.load(FILM);
    screen.play();
    s.world.run(5_000);
    return { ...s, screen };
  }

  it('counts on between what it hears', () => {
    const { world, app, screen } = playing();
    for (let i = 0; i < 20; i++) {
      world.run(70);
      expect(Math.abs(screen.read().time - must(app.film).time)).toBeLessThan(0.02);
    }
  });

  it('is at the new place from the moment it’s told to jump, whatever the app said just before', () => {
    const { world, app, screen } = playing();
    app.say(); // on its way while the page asks for the jump
    screen.seek(900);
    for (let i = 0; i < 10; i++) {
      expect(screen.read()).toMatchObject({ seeking: true, ready: false });
      expect(screen.read().time).toBeCloseTo(900, 1);
      world.run(5);
    }
    world.run(1_000);
    expect(screen.read()).toMatchObject({ seeking: false, ready: true });
    expect(screen.read().time).toBeGreaterThan(900);
  });

  it('stands still from the moment it’s told to pause', () => {
    const { world, screen } = playing();
    screen.pause();
    const { time, paused } = screen.read();
    expect(paused).toBe(true);
    world.run(4);
    expect(screen.read().time).toBe(time);
  });
});

describe('when it breaks off', () => {
  async function broken(why: PlayerState['why'], status: number, address: string | null) {
    const s = setup();
    const screen = s.make();
    screen.load(FILM);
    screen.sounds().pick(1);
    screen.setCaption(2, 0);
    screen.play();
    s.world.run(10_000);
    s.site(status, address);
    s.app.asked = [];
    s.app.say({ state: 'failed', why });
    s.world.run(BRIDGE_MS);
    await settled();
    return { ...s, screen };
  }

  it('goes on where it was with a new address, with the same sound and captions', async () => {
    const { world, app, asks, screen, failed } = await broken('expired', 403, 'https://films.test/new');
    expect(app.asked).toEqual([
      'open https://films.test/new',
      'sound {"volume":1,"muted":false,"track":3}',
      'captions {"track":2,"delay":0}',
      'play',
    ]);
    world.run(1_000);
    expect(must(app.opened).at).toBeGreaterThan(8);
    expect(screen.read()).toMatchObject({ ready: true, paused: false });
    expect([asks('close'), failed]).toEqual([[], []]);
  });

  it('tries again when its site has trouble, and says so when that never helps', async () => {
    const { world, app, asks, failed } = await broken('network', 503, null);
    for (const wait of [1_000, 3_000, 8_000, 15_000]) {
      expect(failed).toEqual([]);
      const before = asks('open').length;
      world.run(wait);
      expect(asks('open')).toHaveLength(before + 1);
      world.run(BRIDGE_MS);
      app.say({ state: 'failed', why: 'network' });
      world.run(BRIDGE_MS);
      await settled();
    }
    expect(failed).toEqual(['server']);
  });

  it('says at once when the phone can’t play it', async () => {
    const { failed, screen, asks } = await broken('unsupported', 200, null);
    expect(failed).toEqual(['format']);
    expect(screen.read()).toMatchObject({ why: 'no', ready: false });
    expect(asks('open')).toEqual([]);
  });
});

describe('one player for the whole app', () => {
  it('is let go by who has it, and not by who had it before', () => {
    const { app, world, asks, make } = setup();
    const [alone, room] = [make(), make()] as [PhoneScreen, PhoneScreen];
    alone.load(FILM);
    world.run(100);
    room.load(FILM);
    world.run(100);
    alone.pause();
    alone.destroy();
    expect(asks('close').concat(asks('pause'))).toEqual([]);
    expect(app.film).not.toBeNull();
    room.destroy();
    expect(asks('close')).toHaveLength(1);
  });

  it('is closed when it was only asked what is in a film', async () => {
    const { asks, make } = setup();
    const screen = make();
    await screen.look('/film/night.mkv');
    screen.clear();
    expect(asks('close')).toHaveLength(1);
  });
});

describe('sound and captions from inside the file', () => {
  it('offers the sounds this phone plays, and goes back to the usual one', () => {
    const { make, asks } = setup();
    const screen = make();
    screen.load(FILM);
    expect(screen.sounds()).toMatchObject({
      list: [
        { label: 'Hindi', language: 'hi' },
        { label: 'English (Commentary)', language: 'en' },
      ],
      now: 0,
    });
    screen.sounds().pick(1);
    expect(screen.sounds().now).toBe(1);
    screen.sounds().pick(0);
    expect(asks('sound').slice(1)).toEqual([
      'sound {"volume":1,"muted":false,"track":3}',
      'sound {"volume":1,"muted":false,"track":1}',
    ]);
  });

  it('hears words of its own film only', () => {
    const { make, app, words, world } = setup();
    const screen = make();
    screen.load(FILM);
    world.run(100);
    app.read({ track: 1, from: 1, to: 2, text: 'Hi' });
    screen.clear();
    app.read({ track: 1, from: 3, to: 4, text: 'Too late' });
    expect(words.map((w) => w.text)).toEqual(['Hi']);
  });

  it('leaves out words that lie next to the film as a file, not pictures of words', () => {
    const captions = [
      { ...track(1, 'application/x-subrip', { language: 'en' }), kind: 'words' as const, forced: false },
      { ...track(2, 'application/pgs', { language: 'en' }), kind: 'pictures' as const, forced: false },
      { ...track(3, 'text/x-ssa', { language: 'hi' }), kind: 'words' as const, forced: true },
    ];
    const files = [{ label: 'English', url: '/en.vtt', language: 'eng' }];
    expect(captionsIn({ ...LOOK, captions }, files)).toEqual([
      { app: 2, label: 'English', language: 'en' },
      { app: 3, label: 'Hindi (only signs and foreign words)', language: 'hi' },
    ]);
    expect(captionsIn({ ...LOOK, captions }, []).map((c) => c.app)).toEqual([1, 2, 3]);
  });
});

describe('which films the app’s player gets', () => {
  const plays: Plan = { do: 'play', sound: 1, mute: null };
  const words = { ...track(1, 'application/x-subrip'), kind: 'words' as const, forced: false };
  it.each<[string, Partial<PlayerLook>, Plan | null, boolean, boolean]>([
    ['one the page plays well: no', {}, plays, false, false],
    ['one whose sound the page can’t play', {}, { ...plays, mute: 'DTS' }, false, true],
    ['one the page would have to take apart', {}, { do: 'feed', picture: '', sound: null, mute: null }, false, true],
    ['one whose picture the page can’t show', {}, { do: 'nothing', picture: 'HEVC' }, false, true],
    ['one the page can’t read', {}, null, false, true],
    ['one with captions inside that a page never shows', { captions: [words] }, plays, false, true],
    ['the same with captions next to it: no', { captions: [words] }, plays, true, false],
    ['one whose picture the phone can’t show: no', { picture: undefined }, null, false, false],
    ['one with no sound the phone plays: no', { sounds: LOOK.sounds.slice(1, 2) }, plays, false, false],
  ])('%s', (_, look, plan, beside, app) => expect(isForApp({ ...LOOK, ...look }, plan, beside)).toBe(app));
});
