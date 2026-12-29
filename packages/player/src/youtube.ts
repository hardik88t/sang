// YouTube, played by YouTube's own player in a frame. Sang lies over it with its
// own buttons, so taps never reach the frame.
//
// It differs from a file in three ways. It doesn't say whether a stopped video
// has loaded, so it's played for a moment without sound first, behind the cover:
// then it starts at once when the room does. It takes only certain speeds. And
// its place is a little stale each time it's read.
import { YOUTUBE, type DriverState, type Secs } from '@sang/sync';
import type { Reason } from './reasons';
import type { Screen, ScreenHooks } from './types';

const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;
const CUED = 5;

// The parts of YouTube's script used here: https://developers.google.com/youtube/iframe_api_reference
export interface YtPlayer {
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(secs: number, ahead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getVideoLoadedFraction(): number;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  getAvailablePlaybackRates(): number[];
  setVolume(to: number): void;
  mute(): void;
  unMute(): void;
  loadModule?(name: string): void;
  unloadModule?(name: string): void;
  getOption?(module: string, name: string): unknown;
  setOption?(module: string, name: string, value: unknown): void;
  getIframe(): HTMLIFrameElement;
  destroy(): void;
}
export interface YtApi {
  Player: new (el: HTMLElement, o: {
    videoId: string;
    width: string;
    height: string;
    host: string;
    playerVars: Record<string, string | number>;
    events: Partial<Record<'onReady' | 'onApiChange' | 'onAutoplayBlocked', () => void> & Record<'onStateChange' | 'onError', (e: { data: number }) => void>>;
  }) => YtPlayer;
}

const SCRIPT = 'https://www.youtube.com/iframe_api';
let api: Promise<YtApi> | null = null;

/** YouTube's script, once. */
export function loadYouTube(): Promise<YtApi> {
  const w = window as unknown as { YT?: YtApi; onYouTubeIframeAPIReady?: () => void };
  return (api ??= new Promise<YtApi>((resolve, reject) => {
    if (w.YT?.Player) { resolve(w.YT); return; }
    w.onYouTubeIframeAPIReady = () => (w.YT ? resolve(w.YT) : reject(new Error('YouTube')));
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onerror = () => { api = null; s.remove(); reject(new Error('YouTube')); };
    document.head.append(s);
  }));
}

const ERRORS: Record<number, Reason> = { 2: 'yt-gone', 5: 'yt-error', 100: 'yt-gone', 101: 'yt-owner', 150: 'yt-owner', 153: 'yt-refused' };

/** YouTube's player gets this long to show up. */
const READY_MS = 20_000;
/** The moment of playing without sound may take this long. An advert takes longer: then it's as ready as it gets. */
const WARM_MS = 8_000;
/** Told to play and nothing at all happened for this long: it wants a tap. */
const TAP_MS = 4_000;
/** It isn't told the same thing again before this. */
const OBEY_MS = 1_500;
/** Its place is taken from a jump until it says so itself, for this long. */
const JUMP_MS = 4_000;

export interface YtCaption { language: string; label: string }

export function createYouTubeScreen(box: HTMLElement, hooks: ScreenHooks & { captions?(list: YtCaption[]): void }, { load = loadYouTube, now = () => performance.now() } = {}) {
  let player: YtPlayer | null = null;
  let up = false;                         // the player is there and has the video
  let id: string | null = null;
  let startAt: Secs = 0;
  let run = 0;
  let state = -1;
  let wants = false;
  let toldAt = -Infinity;
  let moved = true;                       // it did something since it was told to play
  let warm: 'no' | 'going' | 'stopping' | 'done' = 'no';
  let broken: Reason | null = null;
  let tap: 'sound' | 'all' | null = null;
  let volume = 1;
  let muted = false;
  let rate = 1;
  let shown = false;                      // it has really played: the cover can go
  let jump: { to: Secs; at: number } | null = null;
  let raw = { time: 0, at: 0 };
  let caption: { language: string | null; size: number } = { language: null, size: 0 };
  let timers: Record<'ready' | 'warm' | 'tap', ReturnType<typeof setTimeout> | null> = { ready: null, warm: null, tap: null };

  const stopTimer = (which: keyof typeof timers) => { if (timers[which] !== null) clearTimeout(timers[which]); timers[which] = null; };
  const later = (which: keyof typeof timers, ms: number, fn: () => void) => { stopTimer(which); timers[which] = setTimeout(() => { timers[which] = null; fn(); }, ms); };
  const stopTimers = () => { for (const t of ['ready', 'warm', 'tap'] as const) stopTimer(t); };

  function applySound() {
    if (!player || !up) return;
    player.setVolume(Math.round(volume * 100));
    if (muted || tap !== null || warm === 'going' || warm === 'stopping') player.mute();
    else player.unMute();
  }
  function applyRate() {
    if (!player || !up || player.getPlaybackRate() === rate) return;
    const can = player.getAvailablePlaybackRates();
    if (can.includes(rate)) player.setPlaybackRate(rate);
  }
  const giveUp = (why: Reason) => { stopTimers(); broken = why; hooks.failed(why); hooks.changed(); };

  // ---------- Getting ready ----------

  function gotVideo() {
    stopTimer('ready');
    up = true;
    state = CUED;
    applyRate();
    warm = 'going';
    applySound();
    player!.playVideo();
    later('warm', WARM_MS, warmed);
    applyCaptions();
    hooks.changed();
  }
  function warmed() {
    stopTimer('warm');
    warm = 'done';
    if (!player) return;
    if (!wants && (state === PLAYING || state === BUFFERING)) player.pauseVideo();
    applySound();
    hooks.changed();
  }

  function onState(next: number) {
    state = next;
    if (next !== -1 && next !== CUED) moved = true;
    if (next === CUED && !up) { gotVideo(); return; }
    if (warm === 'going' && next === PLAYING) {
      if (wants) warmed();
      else { warm = 'stopping'; player!.pauseVideo(); }
    } else if (warm === 'stopping' && next === PAUSED) {
      // The moment it played has moved it on.
      seekTo(jump?.to ?? startAt);
      warmed();
    } else if (warm === 'done') {
      if (next === PLAYING) {
        stopTimer('tap');
        if (wants) shown = true;
        else hooks.outside('play');
        applyRate();
        applyCaptions();
      } else if (next === PAUSED && wants && now() - toldAt > OBEY_MS) hooks.outside('pause');
    }
    hooks.changed();
  }

  function blocked() {
    if (warm === 'going') { warmed(); return; }          // it can't even without sound: play() asks for the tap
    if (tap === null && !muted) {
      tap = 'sound';
      applySound();
      player?.playVideo();
      later('tap', TAP_MS, () => { if (wants && !moved) { tap = 'all'; hooks.changed(); } });
    } else tap = 'all';
    hooks.changed();
  }

  // ---------- Captions ----------

  function applyCaptions() {
    if (!player || !up) return;
    if (!caption.language) {
      player.setOption?.('captions', 'track', {});
      player.unloadModule?.('captions');
      return;
    }
    player.loadModule?.('captions');
    player.setOption?.('captions', 'track', { languageCode: caption.language });
    player.setOption?.('captions', 'fontSize', caption.size);
  }
  function listCaptions() {
    const list = player?.getOption?.('captions', 'tracklist');
    if (!Array.isArray(list) || !list.length) return;
    hooks.captions?.(list.filter((t) => typeof t?.languageCode === 'string').map((t) => ({ language: t.languageCode, label: t.displayName || t.languageName || t.languageCode })));
  }

  // ---------- Its place ----------

  function seekTo(to: Secs) {
    jump = { to, at: now() };
    player?.seekTo(to, true);
  }
  function time(): Secs {
    if (!player || !up) return startAt;
    const said = player.getCurrentTime() || 0;
    const t = now();
    if (said !== raw.time) raw = { time: said, at: t };
    if (jump) {
      const since = t - jump.at;
      if (warm !== 'done') return jump.to;
      if (since < JUMP_MS && Math.abs(said - jump.to) > 0.75 + since / 1000) return jump.to;
      jump = null;
    }
    // It says its place a few times a second: between those it has moved on.
    return state === PLAYING ? said + Math.min(1, (t - raw.at) / 1000) * player.getPlaybackRate() : said;
  }

  const screen = {
    limits: YOUTUBE,
    load(video: { id: string; at: Secs }) {
      stopTimers();
      const me = ++run;
      id = video.id;
      startAt = video.at;
      up = false;
      state = -1;
      warm = 'no';
      broken = null;
      jump = null;
      shown = false;
      raw = { time: 0, at: 0 };
      const start = Math.max(0, Math.floor(video.at));
      hooks.changed();
      later('ready', READY_MS, () => giveUp('yt-load'));
      if (player) { player.cueVideoById({ videoId: video.id, startSeconds: start }); return; }
      load().then((YT) => {
        if (me !== run || player) return;
        const el = document.createElement('div');
        box.replaceChildren(el);
        player = new YT.Player(el, {
          videoId: video.id, width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com',
          playerVars: { controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, cc_load_policy: 0, start, origin: location.origin, enablejsapi: 1 },
          events: {
            onReady: () => {
              const frame = player!.getIframe();
              frame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
              frame.setAttribute('tabindex', '-1');
              if (id === video.id) gotVideo();
              else if (id) player!.cueVideoById({ videoId: id, startSeconds: Math.floor(startAt) });    // another was asked for meanwhile
            },
            onStateChange: (e) => { if (id) onState(e.data); },
            onApiChange: () => { applyCaptions(); listCaptions(); },
            onAutoplayBlocked: blocked,
            onError: (e) => { if (id) giveUp(ERRORS[e.data] ?? 'yt-error'); },
          },
        });
      }, () => { if (me === run) giveUp('yt-load'); });
    },
    again() { if (id) screen.load({ id, at: startAt }); },
    read(): DriverState {
      const length = up && player ? player.getDuration() || null : null;
      const at = time();
      if (up && warm === 'done') startAt = at;
      const going = state === PLAYING || state === BUFFERING;
      const obeying = wants && now() - toldAt < OBEY_MS;
      return {
        time: at,
        paused: !going && !obeying,
        seeking: jump !== null,
        ready: warm === 'done' && !broken && state !== BUFFERING && (going || state === PAUSED || state === ENDED || !wants),
        ended: state === ENDED,
        length,
        rate: player && up ? player.getPlaybackRate() : rate,
        loadedAt: (t) => Boolean(length && player && player.getVideoLoadedFraction() * length > t + 0.5),
        ...(broken ? { why: 'no' as const } : tap === 'all' ? { why: 'tap' as const } : {}),
      };
    },
    play() {
      wants = true;
      if (!player || !up || broken || tap === 'all' || now() - toldAt < OBEY_MS) return;
      if (warm === 'going' || warm === 'stopping') { if (state === PLAYING) warmed(); return; }
      if (state === PLAYING) return;
      toldAt = now();
      moved = false;
      // No one has touched this page yet: with sound, YouTube wouldn't start.
      if (tap === null && !muted && navigator.userActivation && !navigator.userActivation.hasBeenActive) { tap = 'sound'; applySound(); }
      player.playVideo();
      later('tap', TAP_MS, () => { if (wants && !moved) { tap = 'all'; hooks.changed(); } });
    },
    pause() {
      wants = false;
      toldAt = -Infinity;
      stopTimer('tap');
      if (warm === 'done' && (state === PLAYING || state === BUFFERING)) player?.pauseVideo();
    },
    seek(to: Secs) {
      startAt = to;
      if (up) seekTo(to);
      hooks.changed();
    },
    setRate(next: number) { rate = next; applyRate(); },
    tap: () => tap,
    tapped() {
      if (tap === null) return;
      tap = null;
      applySound();
      if (wants && state !== PLAYING) { toldAt = -Infinity; screen.play(); }
      hooks.changed();
    },
    sound(v: number, m: boolean) {
      volume = Math.max(0, Math.min(1, v));
      muted = m;
      applySound();
    },
    /** YouTube only says how much, not from where. */
    loaded: () => {
      const length = up && player ? player.getDuration() : 0;
      return length ? [[0, player!.getVideoLoadedFraction() * length] as const] : [];
    },
    picture: () => null,
    reason: () => broken,
    /** YouTube's own big buttons show until it has played: a picture belongs over it until then. */
    covered: () => !shown,
    /** `size`: -1 small, 0 normal, up to 3. */
    setCaption(language: string | null, size = caption.size) { caption = { language, size }; applyCaptions(); },
    clear() {
      stopTimers();
      run += 1;
      id = null;
      up = false;
      wants = false;
      warm = 'no';
      state = -1;
      broken = null;
      hooks.captions?.([]);
      player?.stopVideo();
    },
    destroy() {
      screen.clear();
      player?.destroy();
      player = null;
      box.replaceChildren();
    },
  } satisfies Screen & Record<string, unknown>;
  return screen;
}
export type YouTubeScreen = ReturnType<typeof createYouTubeScreen>;
