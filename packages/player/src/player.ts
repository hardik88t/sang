// The player. One per room (or per visit alone): it lives outside React, so the
// film goes on when the page around it changes. It owns the <video> and the
// YouTube frame, both inside `box`, which the page puts where it likes.
//
// In: what the room says (receive, connected, disconnected) and what a person
// does (do, ...). Out: messages for the room, and stores for the page to draw.
import { createEngine, createPlaybackClient, positionAt, type Film, type PlayCommand, type PlaybackView, type QueueView, type Secs, type ToDevice, type ToRoom } from '@sang/sync';
import { createCaptions, type CaptionState } from './captions';
import { createProgress, type Place } from './progress';
import { createShare } from './share';
import { createShowing, type Showing } from './showing';
import { createSleep } from './sleep';
import { createSmallWindow, SMALL_WORDS } from './small';
import { createSounds, type SoundState } from './sound/sounds';
import { createStore, type Store } from './store';
import { createStrainWatch } from './strain';
import { createSystem } from './system';
import type { Tv } from './tv/cast';
import { createTvEngine } from './tv/engine';
import type { FilmSource, Range } from './types';
import { createVideoScreen, type Quality } from './video';
import { createYouTubeScreen } from './youtube';

export interface PlayerHooks {
  /** To the room. false when there's no connection. */
  send(msg: ToRoom): boolean;
  source: FilmSource;
  /** This device's id in the room. */
  me(): string | null;
  /** Watching alone: a pause made by the system is a real one. */
  alone?: boolean;
  /** A phone beside the screen the film is on: it shows no film of its own. */
  companion?: boolean;
  /** A short line for this person. */
  said(text: string): void;
  /** How far they got. `leaving`: the page is going away. */
  place?(place: Place, leaving: boolean): void;
  /** Too many of the film's frames were dropped. */
  strained?(): void;
  /** Small things kept on this device. */
  keep: { get(name: string): string | null; set(name: string, value: string | null): void };
  tv?: Tv | null;
  ice?(): RTCIceServer[];
}

export interface RoomState { view: PlaybackView | null; film: Film | null; queue: QueueView | null; online: boolean }
export interface MovieState extends Showing {
  /** The browser waits for a tap: before it plays at all, or before it gives sound. */
  tap: 'sound' | 'all' | null;
  /** The film should be moving and isn't: it loads. */
  loading: boolean;
  /** The film's picture belongs over YouTube's own. */
  covered: boolean;
  /** No end and no jumping: a live stream, or a film from someone's device. */
  live: boolean;
  /** Paused on this device only. */
  pausedHere: boolean;
  qualities: { list: Quality[]; now: number };
  /** In the system's small window. */
  small: boolean;
  /** This device shares the film, with so many. */
  sharing: number | null;
}
export interface ClockState { time: Secs; length: Secs | null; loaded: Range[]; running: boolean }

export type PlayerCommand =
  | Exclude<PlayCommand, { do: 'back' }>
  | { do: 'toggle' }
  /** So many seconds on, or back. */
  | { do: 'by'; secs: Secs }
  | { do: 'next' };

const LOOK_MS = 250;
const NO_QUALITIES: MovieState['qualities'] = { list: [], now: -1 };
const sameRanges = (a: Range[], b: Range[]) => a.length === b.length && a.every((r, i) => r[0] === b[i]![0] && r[1] === b[i]![1]);

export function createPlayer(hooks: PlayerHooks) {
  const local = () => performance.now();
  const timers = { local, setTimer: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimer: (id: unknown) => clearTimeout(id as number) };

  // ---------- The page's side ----------

  const box = document.createElement('div');
  const el = document.createElement('video');
  const frame = document.createElement('div');
  const alt = document.createElement('audio');
  box.className = 'player-box';
  el.className = 'player-video';
  frame.className = 'player-youtube';
  el.playsInline = true;
  el.preload = 'auto';
  el.disableRemotePlayback = true;                   // Sang casts by itself
  box.append(el, frame, alt);

  const room = createStore<RoomState>({ view: null, film: null, queue: null, online: false });
  const movie = createStore<MovieState>({
    stage: 'none', on: 'none', film: null, opened: null, pct: null, failed: null,
    tap: null, loading: false, covered: false, live: false, pausedHere: false, qualities: NO_QUALITIES, small: false, sharing: null,
  });
  const clock = createStore<ClockState>({ time: 0, length: null, loaded: [], running: false });
  const captionState = createStore<CaptionState>({ list: [], on: null, lines: [], delay: 0, loading: false });
  const soundState = createStore<SoundState>({ list: [], on: null, usual: null, tracks: 'none', delay: 0 });
  const kept = Number(hooks.keep.get('volume') ?? 1);
  const volume = createStore({ level: kept >= 0 && kept <= 1 ? kept : 1, muted: hooks.keep.get('muted') === '1' });

  // ---------- The parts ----------

  let file: Blob | null = null;
  let duck = 1;
  let ahead: Secs = Number(hooks.keep.get('ahead')) || 0;
  let stopped = false;

  const client = createPlaybackClient({
    send: hooks.send, local,
    changed: () => { roomSaid(); },
    refused: (why) => hooks.said(why || 'That didn’t get through. Try again.'),
    peer: (from, data) => { void share.heard(from, data); },
  });
  const engine = createEngine({ client, ...timers, ahead: () => ahead });
  const share = createShare({ send: (to, data) => { client.tell({ t: 'pb.peer', to, data }); }, ice: () => hooks.ice?.() ?? [] });
  const tv = hooks.tv ?? null;
  const screenHooks = {
    changed: () => { engine.look(); look(); },
    outside(did: 'pause' | 'play') {
      // A phone call, or the system: alone it's a pause, in a room it's only this device's.
      if (hooks.alone) client.press({ do: did });
      else engine.pauseHere(did === 'pause');
      look();
    },
  };
  const video = createVideoScreen(el, {
    ...screenHooks,
    failed: (why) => showing.broke(why),
    renew: async () => {
      const film = showing.get().opened;
      return film && hooks.source.renew ? (await hooks.source.renew(film)).url : null;
    },
  });
  const youtube = createYouTubeScreen(frame, { ...screenHooks, failed: (why) => showing.broke(why), captions: (list) => captions.found('yt', list) });
  const tvEngine = tv && createTvEngine({
    client, tv, ...timers,
    failed(why) {
      hooks.said(why === 'late' ? 'The TV didn’t start the film. It plays here again.' : 'This TV can’t play this film. It plays here again.');
      tv.leave();
    },
  });
  const captions = createCaptions({
    changed: (s) => captionState.set(s),
    load: async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Captions: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
    failed: (label) => hooks.said(`Couldn’t read the captions “${label}”.`),
    youtube: (language) => youtube.setCaption(language),
  }, el);
  const sounds = createSounds(el, alt, {
    changed: (s) => soundState.set(s),
    separate: () => applySound(),
    failed: (label) => hooks.said(`Couldn’t play the sound “${label}”. The film’s usual sound is back.`),
    language: { get: () => hooks.keep.get('sound-language'), set: (code) => hooks.keep.set('sound-language', code) },
  });
  const showing = createShowing({
    client, engine, source: hooks.source, video, youtube, share, tv, tvEngine, el,
    me: hooks.me, file: () => file, said: hooks.said,
    changed: () => look(),
    opened(film, inFile) {
      strain.reset();
      captions.reset(film.captions ?? []);
      sounds.reset(film.audio ?? [], inFile && film.kind === 'file' && film.url ? film.url : null);
    },
  });
  const small = createSmallWindow(el, (on) => { captions.smallWindow(on); movie.set({ small: on }); });
  const strain = createStrainWatch();
  const progress = createProgress((place, leaving) => hooks.place?.(place, leaving), local);
  const sleep = createSleep(() => { act({ do: 'pause' }); hooks.said('Sleep timer paused playback'); }, local);
  const system = createSystem({
    play: () => act({ do: 'play' }), pause: () => act({ do: 'pause' }), by: (secs) => act({ do: 'by', secs }),
    seek: (to) => act({ do: 'seek', to }), next: () => act({ do: 'next' }), small: () => { void toggleSmall(); },
  });

  // ---------- Keeping it all in step ----------

  function roomSaid() {
    if (stopped) return;
    room.set({ view: client.view(), film: client.film(), queue: client.queue(), online: client.online() });
    if (!hooks.companion) showing.look();
    engine.look();
    look();
  }

  function applySound() {
    const { level, muted } = volume.get();
    const apart = sounds.separate();
    const quiet = level * duck;
    if (showing.get().on === 'tv') tv?.setSound(quiet, muted);
    video.sound(quiet, muted || apart);
    youtube.sound(quiet, muted);
    alt.volume = quiet;
    alt.muted = muted;
  }

  let captionTimer: ReturnType<typeof setTimeout> | null = null;
  /** Each caption comes and goes at its own moment, not at the next look. */
  function drawCaptions(time: Secs, rate: number) {
    if (captionTimer) clearTimeout(captionTimer);
    const wait = rate ? ((captions.tick(time) - time) / rate) * 1000 : (captions.tick(time), Infinity);
    captionTimer = wait < LOOK_MS ? setTimeout(() => { if (!stopped) drawCaptions(showing.time(), rate); }, Math.max(10, wait)) : null;
  }

  let looks = 0;
  /** What the page shows, from what each part says. */
  function look() {
    if (stopped) return;
    const v = client.view();
    const s = showing.get();
    const screen = showing.screen();
    const at = screen?.read();
    const live = Boolean(at?.free);
    const length = v?.length ?? at?.length ?? null;
    const time = live && at ? at.time : showing.time();
    const running = Boolean(v?.running) && !engine.pausedHere();
    const q = s.on === 'video' ? video.qualities() : NO_QUALITIES;
    const known = movie.get().qualities;
    const { role, watching } = share.state.get();
    movie.set({
      ...s,
      film: s.film ?? client.film(),
      tap: screen?.tap() ?? null,
      loading: s.stage === 'on' && Boolean(v?.playing) && (at ? !at.ready && !at.ended : !v?.running),
      covered: s.on === 'youtube' && youtube.covered(),
      live, pausedHere: engine.pausedHere(),
      qualities: q.now === known.now && q.list.length === known.list.length ? known : q,
      sharing: role === 'host' ? watching : null,
    });
    const loaded = screen?.loaded() ?? [];
    clock.set({ time, length, running, loaded: sameRanges(loaded, clock.get().loaded) ? clock.get().loaded : loaded });
    if (at) sounds.follow(at);
    drawCaptions(time, running && v ? v.rate : 0);
    const film = client.film();
    system.show(film && v ? {
      title: film.title, from: s.on === 'youtube' ? 'YouTube · Sang' : 'Sang', poster: s.opened?.poster ?? null,
      playing: running, pos: time, length: live ? null : length, rate: v.rate, hasNext: Boolean(client.queue()?.items.length),
    } : null);
  }
  const everySoOften = setInterval(() => {
    look();
    const v = client.view();
    const film = client.film();
    if (!v) return;
    const { time, length, running } = clock.get();
    progress.look(film && !film.host && !movie.get().live && length ? { key: film.key, pos: v.over ? length : time, length } : null, running);
    sleep.look({ running: v.playing, pos: client.position(), length: v.length });
    if (++looks % 4 || showing.get().on !== 'video' || document.hidden) return;
    if (video.streamSounds().list.length > 1) sounds.streamHas({ ...video.streamSounds(), pick: video.setStreamSound });
    const q = running ? el.getVideoPlaybackQuality?.() : null;
    if (q && strain.sample(q.droppedVideoFrames, q.totalVideoFrames)) hooks.strained?.();
  }, LOOK_MS);
  let tick: ReturnType<typeof setTimeout> | null = null;
  function keepTime() {
    if (tick) clearTimeout(tick);
    if (stopped) return;
    client.tick();
    tick = setTimeout(keepTime, Math.min(1_000, Math.max(50, client.nextTick())));
  }

  // ---------- The browser around it ----------

  const touched = () => { video.tapped(); youtube.tapped(); applySound(); };
  const TOUCHES = ['pointerup', 'mousedown', 'keydown'] as const;
  const hiding = () => { if (document.visibilityState === 'hidden') progress.leave(); else engine.look(); };
  const leaving = () => progress.leave();
  const loaded = () => sounds.loaded();
  for (const t of TOUCHES) window.addEventListener(t, touched, { capture: true, passive: true });
  document.addEventListener('visibilitychange', hiding);
  window.addEventListener('pagehide', leaving);
  el.addEventListener('loadeddata', loaded);
  const unwatchTv = tv?.state.subscribe(() => { showing.moved(); applySound(); });

  // ---------- What a person does ----------

  async function toggleSmall() {
    const why = showing.get().on === 'youtube' ? 'youtube' : await small.toggle();
    if (why) hooks.said(SMALL_WORDS[why]);
  }

  function act(cmd: PlayerCommand) {
    const v = client.view();
    if (!v || !client.film()) return;
    switch (cmd.do) {
      case 'toggle':
        if (v.hold) act({ do: 'release' });
        else act({ do: v.playing && !v.over && !engine.pausedHere() ? 'pause' : 'play' });
        return;
      case 'play':
        if (engine.pausedHere()) engine.pauseHere(false);
        if (!v.playing || v.over || v.hold || cmd.from !== undefined) client.press(cmd);
        break;
      case 'by': act({ do: 'seek', to: positionAt(v, client.clock.now(), v.length) + cmd.secs }); return;
      case 'seek': if (!movie.get().live) client.press({ do: 'seek', to: Math.max(0, Math.min(cmd.to, v.length ?? Infinity)) }); break;
      case 'next': client.ask({ do: 'next' }); break;
      default: client.press(cmd);
    }
    engine.look();
  }

  applySound();
  keepTime();

  return {
    box, video: el,
    room: room as Store<RoomState>,
    movie: movie as Store<MovieState>,
    clock: clock as Store<ClockState>,
    volume: volume as Store<{ level: number; muted: boolean }>,
    captions: { state: captionState as Store<CaptionState>, pick: captions.pick, addOwn: captions.addOwn, setDelay: captions.setDelay },
    sounds: { state: soundState as Store<SoundState>, look: sounds.look, pick: sounds.pick, addOwn: sounds.addOwn, removeOwn: sounds.removeOwn, setDelay: sounds.setDelay },
    sleep: { state: sleep.state as Store<ReturnType<typeof sleep.state.get>>, set: sleep.set, left: sleep.left },
    tv,

    // From the room.
    receive: client.receive,
    connected() { client.connected(); keepTime(); },
    disconnected: client.disconnected,
    woke: client.woke,

    do: act,
    /** Changes the queue, or puts a film on. */
    ask: client.ask,
    /** Seconds into the film, right now. */
    time: (): Secs => showing.time(),
    /** Try the film again. */
    again: showing.again,
    toggleSmall,
    setVolume(level: number) {
      const clean = Math.max(0, Math.min(1, level));
      // Down to nothing is muted, and unmuting brings back what could be heard.
      volume.set(clean === 0 ? { muted: true } : { level: clean, muted: false });
      hooks.keep.set('volume', String(volume.get().level));
      hooks.keep.set('muted', clean === 0 ? '1' : null);
      applySound();
    },
    setMuted(muted: boolean) {
      volume.set({ muted });
      hooks.keep.set('muted', muted ? '1' : null);
      applySound();
    },
    /** Quieter while someone talks: 1 is as loud as it's set. */
    duck(to: number) { duck = Math.max(0, Math.min(1, to)); applySound(); },
    setQuality: video.setQuality,
    /** For sound that comes late, over Bluetooth: this device's picture runs so far ahead. */
    ahead: { get: () => ahead, set(secs: Secs) { ahead = secs; hooks.keep.set('ahead', secs ? String(secs) : null); engine.look(); } },
    /** Share a film from this device. */
    share(next: File) {
      file = next;
      client.ask({ do: 'share', title: next.name.replace(/\.[^.]+$/, '') });
    },
    /** The film's own picture on the page, without the bars beside it. null: it isn't known. */
    picture(): { x: number; y: number; width: number; height: number } | null {
      const on = showing.get().on;
      if (on !== 'video' && on !== 'youtube') return null;
      const r = (on === 'video' ? el : frame).getBoundingClientRect();
      const own = on === 'video' ? video.picture() : { width: 16, height: 9 };
      if (!own || !r.width || !r.height) return null;
      const fill = on === 'video' && getComputedStyle(el).objectFit === 'cover';
      const scale = (fill ? Math.max : Math.min)(r.width / own.width, r.height / own.height);
      const width = Math.min(r.width, own.width * scale);
      const height = Math.min(r.height, own.height * scale);
      return { x: r.x + (r.width - width) / 2, y: r.y + (r.height - height) / 2, width, height };
    },
    stop() {
      progress.leave();
      stopped = true;
      clearInterval(everySoOften);
      if (tick) clearTimeout(tick);
      if (captionTimer) clearTimeout(captionTimer);
      for (const t of TOUCHES) window.removeEventListener(t, touched, { capture: true });
      document.removeEventListener('visibilitychange', hiding);
      window.removeEventListener('pagehide', leaving);
      unwatchTv?.();
      showing.stop();
      sounds.stop();
      small.stop();
      system.stop();
      engine.stop();
      video.destroy();
      youtube.destroy();
      box.remove();
    },
  };
}
export type Player = ReturnType<typeof createPlayer>;
