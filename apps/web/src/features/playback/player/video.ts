// The page's own <video>: a file, a stream in pieces, or a picture that comes
// straight from someone's device. It mends what it can by itself (a broken
// connection, an address that ran out) and says plainly when it can't.

import { type DriverState, type Secs, VIDEO } from '@sang/sync';
import type HlsType from 'hls.js';
import type { Feed } from './inside/suit.ts';
import { namedTimers } from './named.ts';
import { NoFile } from './pieces/no-file.ts';
import { type Asking, NETWORK, newAddressHelps, passes, type Reason, whyItBroke } from './reasons.ts';
import type { Range, Screen, ScreenHooks } from './types.ts';

export type VideoFilm =
  /** `feed`: hands it over in pieces, for a file the browser can't play by itself. */
  { url: string; hls?: boolean; feed?: Feed | null; at: Secs } | { stream: MediaStream };

export interface VideoTools {
  loadHls?(): Promise<typeof HlsType>;
  ask?: Asking;
}

/** Tries again after these, while the room hears that this device is loading. */
const AGAIN_MS = [1_000, 3_000, 8_000, 15_000];
/** Playing well for this long: the next trouble is a new one. */
const WELL_MS = 20_000;
/** Nothing at all came in for this long while the player waits: the connection is dead. */
const SILENT_MS = 12_000;
/** The same address isn't replaced twice in a row. */
const RENEW_MS = 60_000;

const HAVE_FUTURE_DATA = 3;
const NETWORK_IDLE = 1;

export interface Quality {
  height: number;
  bitrate: number;
}

const webAsk: Asking = { fetch: (url, init) => fetch(url, init), online: () => navigator.onLine };
const loadHlsJs = () => import('hls.js').then((m) => m.default);

export function createVideoScreen(
  el: HTMLVideoElement,
  hooks: ScreenHooks,
  { loadHls = loadHlsJs, ask = webAsk }: VideoTools = {},
) {
  let film: VideoFilm | null = null;
  let run = 0; // goes up with every load: what an older one still says is dropped
  let wants = false; // told to play
  let starting = false; // play() hasn't been answered yet
  let tap: 'sound' | 'all' | null = null;
  let volume = 1;
  let muted = false;
  let hls: HlsType | null = null;
  let fed: (() => void) | null = null; // stops the pieces
  let broken: Reason | null = null;
  let mending = false;
  let tries = 0;
  let renewedAt = -Infinity;
  let place = 0; // where it was, for a load that has to carry on there
  const timers = namedTimers<'again' | 'well' | 'silent'>();

  const applySound = () => {
    el.volume = volume;
    el.muted = muted || tap !== null;
  };

  // ---------- Loading ----------

  function empty() {
    run += 1;
    starting = false;
    mending = false;
    timers.stopAll();
    hls?.destroy();
    hls = null;
    fed?.();
    fed = null;
  }

  async function start(at: Secs) {
    empty();
    const me = run;
    if (!film) return;
    broken = null;
    place = at;
    if ('stream' in film) {
      el.srcObject = film.stream;
      return;
    }
    if (el.srcObject) el.srcObject = null;
    if (film.hls && !nativeHls(el)) {
      el.removeAttribute('src');
      let Hls: typeof HlsType;
      try {
        Hls = await loadHls();
      } catch {
        if (me === run) void broke(NETWORK);
        return;
      }
      if (me !== run || !film || 'stream' in film) return;
      if (!Hls.isSupported()) {
        giveUp('format');
        return;
      }
      const h = new Hls({ startPosition: at, backBufferLength: 60, liveDurationInfinity: true });
      hls = h;
      let mended = 0;
      h.on(Hls.Events.ERROR, (_, e) => {
        if (me !== run || !e.fatal) return;
        const code = e.response?.code ?? 0;
        if (e.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (mended++ < 2) h.recoverMediaError();
          else giveUp('format');
        } else if (e.type === Hls.ErrorTypes.NETWORK_ERROR) {
          void broke(
            NETWORK,
            code === 404 || code === 410 ? 'gone' : code === 401 || code === 403 ? 'refused' : undefined,
          );
        } else giveUp('format');
      });
      h.on(Hls.Events.MANIFEST_PARSED, () => hooks.changed());
      h.loadSource(film.url);
      h.attachMedia(el);
      return;
    }
    el.preload = 'auto';
    if (film.feed) el.removeAttribute('src');
    else el.src = film.url;
    // Asked for before anything is loaded, so the player starts loading there and not at the beginning.
    if (at > 0) el.currentTime = at;
    fed =
      film.feed?.(el, film.url, {
        failed: (error) => {
          if (me !== run) return;
          console.warn('Film:', error);
          // Its site or the way there, or else what's in the file.
          void broke(error instanceof NoFile ? NETWORK : undefined);
        },
      }) ?? null;
  }

  const giveUp = (why: Reason) => {
    empty();
    broken = why;
    hooks.failed(why);
    hooks.changed();
  };

  /** Something went wrong: mend it if that can be done, or say what it is. */
  async function broke(code: number | undefined, known?: Reason) {
    if (!film || 'stream' in film || mending || broken) return;
    mending = true;
    const me = run;
    const url = film.url;
    hooks.changed();
    const why = known ?? (await whyItBroke(url, code, ask));
    if (me !== run) return;
    if (newAddressHelps(why) && hooks.renew && performance.now() - renewedAt > RENEW_MS) {
      renewedAt = performance.now();
      const next = await hooks.renew().catch(() => null);
      if (me !== run || !film || 'stream' in film) return;
      if (next) {
        film = { ...film, url: next };
        void start(place);
        return;
      }
    }
    const wait = AGAIN_MS[tries];
    if (passes(why) && wait !== undefined) {
      tries += 1;
      timers.start('again', wait, () => void start(place));
      return;
    }
    giveUp(why);
  }

  // ---------- What the <video> says ----------

  const on: Array<[string, () => void]> = [
    [
      'error',
      () => {
        if (el.error && !hls) void broke(el.error.code);
      },
    ],
    [
      'pause',
      () => {
        // Not told to: a phone call, a headset, the system. A new load pauses too, but isn't that.
        if (wants && el.paused && !starting && !el.ended && el.readyState > 0 && !mending) hooks.outside('pause');
        hooks.changed();
      },
    ],
    [
      'play',
      () => {
        if (!wants && !el.paused) hooks.outside('play');
        hooks.changed();
      },
    ],
    [
      'playing',
      () => {
        timers.stop('silent');
        if (tries && !timers.runs('well'))
          timers.start('well', WELL_MS, () => {
            tries = 0;
          });
        hooks.changed();
      },
    ],
    [
      'waiting',
      () => {
        listen();
        hooks.changed();
      },
    ],
    ['stalled', () => listen()],
    [
      'progress',
      () => {
        if (timers.runs('silent')) listen();
      },
    ],
    [
      'canplay',
      () => {
        timers.stop('silent');
        hooks.changed();
      },
    ],
    ...['loadedmetadata', 'seeked', 'ended', 'durationchange', 'resize', 'suspend', 'emptied'].map(
      (name): [string, () => void] => [name, () => hooks.changed()],
    ),
  ];
  for (const [name, fn] of on) el.addEventListener(name, fn);

  /** From now on something has to come in, or the connection is taken for dead. */
  function listen() {
    if (!film || 'stream' in film || hls || fed || broken || mending || el.readyState >= HAVE_FUTURE_DATA) return;
    if (!/^(https?:|\/)/.test(film.url)) return;
    timers.start('silent', SILENT_MS, () => {
      if (el.readyState < HAVE_FUTURE_DATA && !mending) void broke(NETWORK, 'server');
    });
  }

  // ---------- Playing ----------

  function tryPlay() {
    const me = run;
    starting = true;
    applySound();
    el.play().then(
      () => {
        if (me === run) {
          starting = false;
          hooks.changed();
        }
      },
      (err: unknown) => {
        if (me !== run) return;
        starting = false;
        if ((err as Error)?.name !== 'NotAllowedError') return; // a pause or a new film came in between
        if (tap === null && !muted) {
          // Without sound it may: the film stays in step, and the sound comes with the first tap.
          tap = 'sound';
          tryPlay();
        } else tap = 'all';
        hooks.changed();
      },
    );
  }

  const ranges = (r: TimeRanges): Range[] =>
    Array.from({ length: r.length }, (_, i) => [r.start(i), r.end(i)] as const);

  const screen = {
    limits: hooks.limits ?? VIDEO,
    load(next: VideoFilm) {
      film = next;
      tries = 0;
      renewedAt = -Infinity;
      void start('at' in next ? next.at : 0);
      hooks.changed();
    },
    /** Try again after giving up. */
    again() {
      tries = 0;
      renewedAt = -Infinity;
      if (film) void start(place);
      hooks.changed();
    },
    read(): DriverState {
      const free = Boolean(film && 'stream' in film) || el.duration === Infinity;
      if (!mending && !broken && el.readyState > 0) place = el.currentTime;
      // A browser that saves data loads no more until it plays: that's as ready as it gets.
      const enough =
        el.readyState >= HAVE_FUTURE_DATA ||
        (el.paused && el.readyState > 0 && el.networkState === NETWORK_IDLE && !hls && !fed && !free);
      return {
        time: mending || broken ? place : el.currentTime,
        paused: el.paused,
        seeking: el.seeking,
        ready: enough && !mending && !broken,
        ended: el.ended,
        length: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null,
        rate: el.playbackRate,
        loadedAt: (at) =>
          ranges(el.buffered).some(([from, to]) => from <= at + 0.05 && (to > at + 0.5 || to >= el.duration - 0.1)),
        ...(free ? { free } : {}),
        ...(broken ? { why: 'no' as const } : tap === 'all' ? { why: 'tap' as const } : {}),
      };
    },
    play() {
      wants = true;
      if (tap === 'all' || starting || !el.paused || broken || mending || !film) return;
      tryPlay();
    },
    pause() {
      wants = false;
      if (!el.paused) el.pause();
    },
    seek(to: Secs) {
      place = to;
      if (mending || broken) return;
      el.currentTime = to;
    },
    setRate(rate: number) {
      // Both, or a new load would go back to the normal speed.
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
    },
    tap: () => tap,
    tapped() {
      if (tap === null) return;
      tap = null;
      applySound();
      if (wants && el.paused) tryPlay();
      hooks.changed();
    },
    sound(v: number, m: boolean) {
      volume = Math.max(0, Math.min(1, v));
      muted = m;
      applySound();
    },
    loaded: () => ranges(el.buffered),
    picture: () => (el.videoWidth ? { width: el.videoWidth, height: el.videoHeight } : null),
    reason: () => broken,
    /** A stream's own sizes, and which one plays (-1: whichever fits). */
    qualities: (): { list: Quality[]; now: number } =>
      hls
        ? {
            list: hls.levels.map((l) => ({ height: l.height, bitrate: l.bitrate })),
            now: hls.autoLevelEnabled ? -1 : hls.currentLevel,
          }
        : { list: [], now: -1 },
    setQuality(n: number) {
      if (hls) hls.nextLevel = n;
    },
    /** Sound tracks inside a stream. */
    streamSounds: () =>
      hls
        ? { list: hls.audioTracks.map((t) => ({ label: t.name, language: t.lang })), now: hls.audioTrack }
        : { list: [], now: -1 },
    setStreamSound(n: number) {
      if (hls) hls.audioTrack = n;
    },
    clear() {
      empty();
      film = null;
      broken = null;
      wants = false;
      if (!el.paused) el.pause();
      if (el.srcObject) el.srcObject = null;
      if (el.hasAttribute('src')) {
        el.removeAttribute('src');
        el.load();
      }
      el.defaultPlaybackRate = el.playbackRate = 1;
    },
    destroy() {
      screen.clear();
      for (const [name, fn] of on) el.removeEventListener(name, fn);
    },
  } satisfies Screen & Record<string, unknown>;
  return screen;
}
export type VideoScreen = ReturnType<typeof createVideoScreen>;

/** Safari and phones like it play streams in pieces by themselves. */
export function nativeHls(el: HTMLVideoElement): boolean {
  const mse = 'ManagedMediaSource' in globalThis || 'MediaSource' in globalThis;
  return !mse && el.canPlayType('application/vnd.apple.mpegurl') !== '';
}
