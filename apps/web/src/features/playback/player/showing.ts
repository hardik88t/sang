// The film the room has on, shown on this device: opened, and put on the screen
// it needs. A <video>, YouTube, a TV, or straight from the device it's shared
// from. Until a screen has it, the room hears why this device isn't ready.
import type { Film, NotReady } from '@sang/protocol';
import { type Driver, type Engine, type PlaybackClient, type Secs, VIDEO } from '@sang/sync';
import type { TvEngine } from '../../cast/engine.ts';
import type { Tv } from '../../cast/tv.ts';
import { type Reason, WORDS } from './reasons.ts';
import type { Share } from './share.ts';
import { CannotOpen, type FilmSource, type Opened, type Screen } from './types.ts';
import type { VideoScreen } from './video.ts';
import type { YouTubeScreen } from './youtube.ts';

export type On = 'video' | 'youtube' | 'tv' | 'none';

export interface Showing {
  stage: 'none' | 'opening' | 'on' | 'failed';
  on: On;
  /** The room's film. */
  film: Film | null;
  /** The same film as this device opened it. */
  opened: Opened | null;
  /** It's being made ready on this device, 0 to 100. */
  pct: number | null;
  failed: { why: Reason; text: string } | null;
}

export interface ShowingParts {
  client: PlaybackClient;
  engine: Engine;
  source: FilmSource;
  video: VideoScreen;
  youtube: YouTubeScreen;
  share: Share;
  /** The TV it can go to, and what keeps that in time. */
  tv: { device: Tv; engine: TvEngine } | null;
  el: HTMLVideoElement;
  /** This device's id in the room. */
  me(): string | null;
  /** The file this device shares. */
  file(): Blob | null;
  changed(): void;
  /** A film was opened: its captions and sounds are known. */
  opened(film: Opened, inFile: boolean): void;
  said(text: string): void;
}

const NOTHING: Showing = { stage: 'none', on: 'none', film: null, opened: null, pct: null, failed: null };

/** Stands in while there's no screen: it can't play, and says why. */
const standIn = (say: () => { why: NotReady; pct?: number }): Driver => ({
  limits: VIDEO,
  read: () => ({
    time: 0,
    paused: true,
    seeking: false,
    ready: false,
    ended: false,
    length: null,
    rate: 1,
    loadedAt: () => false,
    free: true,
    ...say(),
  }),
  play() {},
  pause() {},
  seek() {},
  setRate() {},
});

const isSame = (a: Film | null, b: Film | null) =>
  a?.key === b?.key && a?.version === b?.version && a?.host === b?.host;

export function createShowing(p: ShowingParts) {
  const { client, engine, video, youtube, share, tv } = p;
  let now = NOTHING;
  let turn = -1;
  let run = 0;
  let opening: AbortController | null = null;
  let objectUrl: string | null = null;

  const set = (patch: Partial<Showing>) => {
    now = { ...now, ...patch };
    p.changed();
  };
  const waiting = standIn(() =>
    now.stage === 'failed' ? { why: 'no' } : now.pct === null ? { why: 'load' } : { why: 'prepare', pct: now.pct },
  );

  function clearScreens(but?: On) {
    if (but !== 'video') video.clear();
    if (but !== 'youtube') youtube.clear();
    if (but !== 'tv' && tv?.engine.on()) {
      tv.engine.stop();
      tv.device.clear();
    }
  }
  function letGo() {
    run += 1;
    opening?.abort();
    opening = null;
    share.stop();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  function fail(why: Reason, text: string = WORDS[why]) {
    if (now.film) p.source.unable?.(now.film, why);
    set({ stage: 'failed', failed: { why, text }, pct: null });
    engine.use(waiting, turn);
  }

  // ---------- Onto a screen ----------

  function use(screen: Screen, on: On) {
    clearScreens(on);
    engine.use(screen, turn);
    set({ stage: 'on', on, pct: null, failed: null });
  }

  async function show(film: Opened) {
    const me = run;
    if (tv?.device.state.get().name) {
      if (film.kind === 'youtube') p.said('YouTube videos can’t go to the TV from here. It plays on this device');
      else if (await toTv(tv, film, me)) return;
      if (me !== run) return;
    }
    const at = client.position();
    if (film.kind === 'youtube') {
      youtube.load({ id: film.url, at });
      use(youtube, 'youtube');
    } else {
      video.load({ url: film.url, hls: film.kind === 'hls', at });
      use(video, 'video');
    }
  }
  /** true: it's on the TV, or another film came in between. */
  async function toTv(to: { device: Tv; engine: TvEngine }, film: Opened, me: number): Promise<boolean> {
    try {
      if (!p.source.forTv) throw new CannotOpen('tv');
      const { url, type } = await p.source.forTv(film);
      if (me !== run) return true;
      clearScreens('tv');
      engine.use(null);
      to.engine.use({ id: `${film.key} ${film.version ?? ''}`, url, type, title: film.title }, turn);
      set({ stage: 'on', on: 'tv', pct: null, failed: null });
      return true;
    } catch (err) {
      if (me !== run) return true;
      p.said(err instanceof CannotOpen ? err.message : WORDS.tv);
      to.device.leave();
      return false;
    }
  }

  // ---------- Opening ----------

  async function open(film: Film, swap: boolean) {
    const me = run;
    opening = new AbortController();
    let got: Opened;
    try {
      got = await p.source.open(film, {
        signal: opening.signal,
        progress: (pct) => {
          if (me === run && !swap) set({ pct: Math.floor(pct) });
        },
      });
    } catch (err) {
      if (me !== run) return;
      if (swap) return; // the one that's on goes on
      if (err instanceof CannotOpen) fail(err.why, err.message);
      else {
        console.warn('Film:', err);
        fail('unknown');
      }
      return;
    }
    if (me !== run) return;
    set({ opened: got });
    p.opened(got, true);
    await show(got);
  }

  /** Straight from someone's device. */
  function shared(film: Film) {
    if (film.host === p.me()) {
      const file = p.file();
      if (!file) {
        client.ask({ do: 'unshare' });
        fail('share', 'The file isn’t open here any more. Share it again');
        return;
      }
      objectUrl = URL.createObjectURL(file);
      const opened: Opened = { key: film.key, title: film.title, kind: 'file', url: objectUrl };
      set({ opened });
      p.opened(opened, true);
      video.load({ url: objectUrl, at: client.position() });
      use(video, 'video');
      if (!share.host(p.el)) p.said('This browser can’t share a film. Try Chrome or Firefox');
      return;
    }
    p.opened({ key: film.key, title: film.title, kind: 'file', url: '' }, false);
    if (film.host) share.watch(film.host);
  }
  let had: MediaStream | null = null;
  tv?.device.start();
  const unwatch = share.state.subscribe(() => {
    const { role, stream, trouble } = share.state.get();
    if (role !== 'viewer') {
      had = null;
      return;
    }
    if (stream && stream !== had) {
      video.load({ stream });
      use(video, 'video');
    } else if (!stream && trouble && now.stage !== 'failed') fail('share');
    else if (!stream && had) {
      set({ stage: 'opening', on: 'none' });
      engine.use(waiting, turn);
    }
    had = stream;
  });

  function put(film: Film | null, next: number) {
    // The finished copy of what's on: that goes on until the copy is open.
    const swap = next === turn && now.stage === 'on' && !film?.host && Boolean(film);
    letGo();
    turn = next;
    if (!swap) {
      clearScreens();
      now = { ...NOTHING, film, stage: film ? 'opening' : 'none' };
      engine.use(film ? waiting : null, turn);
    } else now = { ...now, film };
    p.changed();
    if (!film) return;
    if (film.host) shared(film);
    else void open(film, swap);
  }

  function stop() {
    letGo();
    clearScreens();
    engine.use(null);
    now = NOTHING;
    turn = -1;
  }

  return {
    get: () => now,
    turn: () => turn,
    /** The room said something: is it still the same film? */
    look() {
      const view = client.view();
      if (!view) return;
      const film = client.film();
      if (view.turn === turn && isSame(film, now.film)) return;
      put(film, view.turn);
    },
    /** The TV was picked, or let go: the same film, somewhere else. */
    moved() {
      if (now.stage !== 'on' || !now.opened || now.film?.host) return;
      const wantsTv = Boolean(tv?.device.state.get().name);
      if (wantsTv === (now.on === 'tv')) return;
      run += 1;
      void show(now.opened);
    },
    /** What's on now is broken for good: the screen says so. */
    broke(why: Reason) {
      if (now.stage === 'on' && now.on !== 'tv') fail(why);
    },
    again() {
      if (now.film) {
        const film = now.film;
        now = NOTHING;
        put(film, turn);
      }
    },
    screen: (): Screen | null =>
      now.stage !== 'on' ? null : now.on === 'video' ? video : now.on === 'youtube' ? youtube : null,
    /** Seconds into the film, wherever it plays. */
    time: (): Secs => (now.on === 'tv' && tv ? tv.engine.time() : engine.time()),
    /** Nothing is shown here any more, until `look`. */
    stop,
    /** Out of the room: the TV stops too. */
    end() {
      stop();
      unwatch();
      if (tv?.device.state.get().name) tv.device.leave();
    },
  };
}
export type ShowingNow = ReturnType<typeof createShowing>;
