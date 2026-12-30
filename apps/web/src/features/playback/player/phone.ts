// The app's own player, for films a page can't play well. Its picture lies under the page. It only does what it's told
// and says at which moment it is where; from there this counts on by itself, so the room's follower sees a player
// like any other.
import type { ErrorCode, PlayerFilm, PlayerLook, PlayerState, PlayerWords } from '@sang/bridge';
import type { NativePlayer } from '@sang/bridge/web';
import type { Timers } from '@sang/kit';
import { type DriverState, type Secs, VIDEO } from '@sang/sync';
import { createMending } from './mend.ts';
import { type Asking, NETWORK, type Reason, webAsk, whyItBroke } from './reasons.ts';
import type { StreamSounds } from './sound/sounds.ts';
import { labelTracks } from './sound/tracks.ts';
import type { Range, Screen, ScreenHooks } from './types.ts';

export interface PhoneOptions {
  hooks: ScreenHooks;
  /** Captions from the film's file, ahead of their time. */
  words(said: PlayerWords): void;
  /** Its picture is on the page. `ready`: it lies there unseen, until it's to take over. */
  seen(how: 'yes' | 'ready' | 'no'): void;
  timers: Timers;
  /** The phone's clock, which the app goes by too. */
  wall?: () => number;
  ask?: Asking;
}

export interface PhoneFilm {
  url: string;
  mime?: string | undefined;
  /** What the app found in it. */
  look: PlayerLook;
  at: Secs;
}

/** What it says this near to a jump's end is said after the jump. */
const NEAR_S = 0.5;
/** And so is all it says this much later. */
const HEARD_MS = 1_000;

/** The app has one player, whoever asks for it here. The last one has it, and what others still say is dropped. */
let turns = 0;

export function createPhoneScreen(
  app: NativePlayer,
  { hooks, words, seen, timers, wall = Date.now, ask = webAsk }: PhoneOptions,
) {
  let film: PlayerFilm | null = null;
  let look: PlayerLook | null = null;
  let turn = 0;
  let said: PlayerState | null = null;
  let wants = false; // told to play
  let place: Secs = 0; // where it is, for a load that has to carry on there
  let jump: { to: Secs; asked: number } | null = null; // it hasn't said yet that it heard
  let rate = 1;
  let volume = 1;
  let muted = false;
  let track: number | undefined; // the sound they picked
  let caption: { track?: number; delay: Secs } = { delay: 0 };
  let broken: Reason | null = null;
  let shown = true; // or it only goes along, for the page's player

  const mending = createMending({
    again(url) {
      if (url && film) film = filmAt(url, film.mime);
      start(place);
    },
    giveUp(why) {
      broken = why;
      hooks.failed(why);
      hooks.changed();
    },
    renew: hooks.renew,
    timers,
  });

  const mine = () => film !== null && turn === turns;
  const soundOut = () => mine() && app.sound({ volume, muted: muted || !shown, ...(track ? { track } : {}) });

  function start(at: Secs) {
    if (!film) return;
    mending.over();
    turn = turns += 1;
    said = jump = broken = null;
    place = at;
    app.open({ ...film, turn, at, rate });
    // Each film starts there without any of this.
    soundOut();
    if (caption.track) app.captions(caption);
    if (wants) app.play();
  }

  /** Where it is by now. */
  function now(): Secs {
    if (jump) return jump.to;
    if (!said || mending.on() || broken) return place;
    const gone = said.playing && wants ? Math.max(0, wall() - said.atWall) / 1000 : 0;
    return Math.min(said.at + gone * said.rate, said.length ?? Number.POSITIVE_INFINITY);
  }

  async function whyOf(why: ErrorCode | undefined, url: string): Promise<Reason> {
    if (why === 'unsupported') return 'format';
    if (why === 'gone') return 'gone';
    return whyItBroke(url, why === 'network' ? NETWORK : undefined, ask);
  }

  const offWords = app.onWords((said) => {
    if (mine() && said.turn === turn) words(said);
  });
  const offState = app.onState((next) => {
    if (!mine() || next.turn !== turn || mending.on() || broken) return;
    if (next.state === 'failed') {
      if (!jump) place = next.at;
      void mending.broke(whyOf(next.why, film?.url ?? ''));
      hooks.changed();
      return;
    }
    // What it said before it heard of a jump is about the old place.
    if (jump && !next.seeking && Math.abs(next.at - jump.to) > NEAR_S && next.atWall - jump.asked < HEARD_MS) return;
    jump = null;
    said = next;
    place = next.at;
    if (next.playing) mending.plays();
    hooks.changed();
  });

  const heard = () => (look?.sounds ?? []).filter((t) => t.plays);
  const screen = {
    limits: hooks.limits ?? VIDEO,
    /** What's in a film, and what this phone can do with it. It stays half open for `load`. */
    async look(url: string, mime?: string): Promise<PlayerLook> {
      turn = turns += 1;
      film = filmAt(url, mime);
      return app.look(film);
    },
    /** `show`: or it goes along unseen and without a sound, until `show`. */
    load(next: PhoneFilm, show = true) {
      // The same film again, from the TV for one: with what was picked for it.
      if (look !== next.look) {
        look = next.look;
        track = undefined;
        caption = { delay: 0 };
      }
      film = filmAt(next.url, next.mime);
      mending.fresh();
      wants = false;
      shown = show;
      start(next.at);
      seen(show ? 'yes' : 'ready');
      hooks.changed();
    },
    show() {
      shown = true;
      seen('yes');
      soundOut();
    },
    read: (): DriverState => ({
      time: now(),
      paused: !wants,
      seeking: jump !== null || Boolean(said?.seeking),
      ready: said?.state === 'ready' && !jump && !mending.on() && !broken,
      ended: said?.state === 'ended' && !jump,
      length: said?.length ?? look?.length ?? null,
      rate: said?.rate ?? rate,
      loadedAt: (at) =>
        screen.loaded().some(([from, to]) => from <= at + 0.05 && (to > at + 0.5 || to >= (said?.length ?? 1e9) - 0.1)),
      ...(broken ? { why: 'no' as const } : {}),
    }),
    play() {
      wants = true;
      if (mine() && !broken && !mending.on()) app.play();
    },
    pause() {
      // It stops here, whatever it says until it has heard.
      if (said) said = { ...said, at: now(), atWall: wall(), playing: false };
      wants = false;
      if (mine()) app.pause();
    },
    seek(to: Secs) {
      place = to;
      if (!mine() || broken || mending.on()) return;
      jump = { to, asked: wall() };
      app.seek(to);
    },
    setRate(next: number) {
      rate = next;
      if (mine()) app.rate(next);
    },
    // An app plays when it's told to.
    tap: () => null,
    tapped() {},
    sound(level: number, off: boolean) {
      volume = level;
      muted = off;
      soundOut();
    },
    loaded: (): Range[] => (said?.loaded ?? []).map(([from = 0, to = 0]) => [from, to] as const),
    picture() {
      const { w = 0, h = 0 } = said?.w ? said : (look?.picture ?? {});
      return w && h ? { width: w, height: h } : null;
    },
    /** The sound tracks in the file that this phone plays. */
    sounds(): StreamSounds {
      const list = heard();
      const labels = labelTracks(
        list.map(({ n, language = 'und', title = null }) => ({ number: n, language, name: title })),
      );
      return {
        list: list.map(({ language }, i) => ({ label: labels[i] ?? '', language })),
        now: Math.max(0, track ? list.findIndex((t) => t.n === track) : list.findIndex((t) => t.usual)),
        pick(i) {
          track = heard()[i]?.n;
          soundOut();
        },
      };
    },
    /** Words come with `onWords`. Pictures of words the app draws by itself. */
    setCaption(next: number | null, delay: Secs) {
      if (next === (caption.track ?? null) && delay === caption.delay) return;
      caption = { ...(next ? { track: next } : {}), delay };
      if (mine()) app.captions(caption);
    },
    clear() {
      mending.over();
      if (mine()) app.close();
      if (film) seen('no');
      film = said = jump = broken = null;
      wants = false;
      rate = 1;
    },
    destroy() {
      screen.clear();
      offState();
      offWords();
    },
  } satisfies Screen & Record<string, unknown>;
  return screen;
}
export type PhoneScreen = ReturnType<typeof createPhoneScreen>;

/** The app knows no page an address could belong to. And it asks in Sang's name, as the page would: Google sends its
    films to nobody else. */
const filmAt = (url: string, mime?: string): PlayerFilm => ({
  url: new URL(url, location.href).href,
  referer: new URL('/', location.href).href,
  ...(mime ? { mime } : {}),
});
