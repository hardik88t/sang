import type { Native } from '@sang/bridge/web';
import { createStore, type Readable, realTimers, type Timers } from '@sang/kit';
import type { RoomClient } from '@sang/room-client';
import { ALONE, connectPlayback, createEngine, createPlaybackClient, type Secs } from '@sang/sync';
import { heard, t } from '@sang/words';
import { fetched } from '@/ui';
import { createTvEngine } from '../../cast/engine.ts';
import type { Tv } from '../../cast/tv.ts';
import { createAct } from './act.ts';
import { createBox, seenPicture, wholePicture } from './box.ts';
import { type CaptionState, createCaptions } from './captions/captions.ts';
import { createFields } from './fields.ts';
import { createHandover } from './handover.ts';
import { createInApp } from './inApp.ts';
import { captionsIn } from './inside/captions.ts';
import { whatLacks } from './inside/missing.ts';
import { createLoudness } from './loudness.ts';
import type { Reason } from './reasons.ts';
import { createShare } from './share.ts';
import { createShowing } from './showing.ts';
import { createSleep } from './sleep.ts';
import { createSmallWindow, smallRefusal } from './small.ts';
import { createSounds, type SoundState } from './sound/sounds.ts';
import { type FilmClock, type Keep, type Movie, NO_MOVIE, NO_QUALITIES, type RoomNow } from './state.ts';
import { createStrain } from './strain.ts';
import { commandOf, createSystem, nowPlaying } from './system.ts';
import type { FilmSource, Opened, Range } from './types.ts';
import { createVideoScreen } from './video.ts';
import { watchWindow } from './window.ts';
import { createYouTubeScreen } from './youtube.ts';

export interface PlayerOptions {
  /** Not joined yet: a room says what is on once, right after the welcome. */
  room: RoomClient;
  source: FilmSource;
  native: Native;
  keep: Keep;
  /** A short line for this person. */
  said(text: string): void;
  /** Watching alone: a pause made by the system is a real one. */
  alone?: boolean;
  /** The clock everything here goes by. */
  timers?: Timers;
  tv?: Tv | null;
  ice?(): RTCIceServer[];
}

const LOOK_MS = 250;
/** A device's own clock that is never set back. */
export const steady: Timers = { now: () => performance.now(), after: realTimers.after };
const sameRanges = (a: readonly Range[], b: readonly Range[]) =>
  a.length === b.length && a.every((r, i) => r[0] === b[i]?.[0] && r[1] === b[i]?.[1]);

/**
 * The player: one for each room, or each visit alone. It lives outside React, so the film goes on when the page
 * around it changes. It owns the <video> and the YouTube frame, both inside `box`, which the page puts where it
 * likes. The page gives it commands and reads its stores.
 */
export function createPlayer(options: PlayerOptions) {
  const { room, source, native, keep, said, alone = false, timers = steady, tv = null } = options;
  const parts = createBox();
  const now = createStore<RoomNow>({ view: null, film: null, queue: null, online: false });
  const movie = createFields<Movie>(NO_MOVIE);
  const clock = createFields<FilmClock>({ time: 0, length: null, loaded: [], running: false });
  const captionState = createStore<CaptionState>({ list: [], on: null, lines: [], delay: 0, loading: false });
  const soundState = createStore<SoundState>({ list: [], on: null, usual: null, tracks: 'none', delay: 0 });

  let file: Blob | null = null;
  let ahead: Secs = Number(keep.get('ahead')) || 0;
  let companion = false;
  let stopped = false;

  // ---- The parts ----

  const client = createPlaybackClient({
    send: (message) => room.send(message),
    local: timers.now,
    changed: roomSaid,
    refused: (why) => said(why ? heard(why) : t('That didn’t get through. Try again')),
    peer: (from, data) => share.heard(from, data),
  });
  const engine = createEngine({ client, timers, ahead: () => ahead });
  const share = createShare({
    send: (to, data) => client.tell({ t: 'pb.peer', to, data }),
    ice: () => options.ice?.() ?? [],
  });
  const screenHooks = {
    changed: () => {
      engine.look();
      look();
    },
    outside(did: 'pause' | 'play') {
      // A phone call, or the system: alone it's a pause, in a room it's only this device's.
      if (alone) client.press({ do: did });
      else engine.pauseHere(did === 'pause');
      look();
    },
  };
  const filmHooks = {
    ...screenHooks,
    ...(alone ? { limits: ALONE } : {}),
    failed: (why: Reason) => showing.broke(why),
    renew: async () => {
      const film = showing.get().opened;
      return film && source.renew ? (await source.renew(film)).url : null;
    },
  };
  const video = createVideoScreen(parts.video, filmHooks);
  const phone = createInApp(native.player, {
    hooks: { ...filmHooks, failed: (why) => handover.broke() || showing.broke(why) },
    timers,
    words: (said) => captions.heard(said),
    box: parts.box,
    whole: () => picture(wholePicture),
    came: () => loudness.again(),
  });
  async function suited(film: Opened, { weak = handover.costly.get(), here = false } = {}) {
    const { suit } = await fetched(() => import('./inside/suit.ts'));
    return suit(film, { language: keep.get('sound-language'), askApp: here ? null : phone.look, weak });
  }
  const handover = createHandover({
    client,
    timers,
    ahead: () => ahead,
    keep,
    page: video,
    phone: phone.screen,
    ask: phone.look && ((film) => suited(film, { weak: true })),
  });
  const youtube = createYouTubeScreen(parts.youtube, {
    ...screenHooks,
    failed: (why) => showing.broke(why),
    captions: (list) => captions.found('yt', list),
  });
  const tvEngine =
    tv &&
    createTvEngine({
      client,
      tv,
      timers,
      failed(why) {
        if (why === 'late') said(t('The TV didn’t start the film. It plays here again'));
        else said(t('This TV can’t play this film. It plays here again'));
        tv.leave();
      },
    });
  const captions = createCaptions(
    {
      changed: captionState.set,
      failed: (label) => said(t('Couldn’t read the captions “{label}”', { label })),
      youtube: (language) => youtube.setCaption(language),
      app: (track, delay) => phone.screen()?.setCaption(track, delay),
    },
    parts.video,
  );
  const sounds = createSounds(parts.video, parts.sound, {
    changed: soundState.set,
    separate: () => loudness.again(),
    failed: (label) => said(t('Couldn’t play the sound “{label}”. The film’s usual sound is back', { label })),
    language: { get: () => keep.get('sound-language'), set: (code) => keep.set('sound-language', code) },
  });
  const loudness = createLoudness(keep, (volume, muted) => {
    if (showing.get().on === 'tv') tv?.setSound(volume, muted);
    video.sound(volume, muted || sounds.separate());
    phone.screen()?.sound(volume, muted || sounds.separate());
    youtube.sound(volume, muted || sounds.separate());
    parts.sound.volume = volume;
    parts.sound.muted = muted;
  });
  const showing = createShowing({
    client,
    engine,
    source,
    video,
    youtube,
    phone: phone.screen,
    handover,
    share,
    tv: tv && tvEngine && { device: tv, engine: tvEngine },
    el: parts.video,
    me: () => room.me.get(),
    file: () => file,
    said,
    changed: () => look(),
    opened(film, inFile) {
      strain.reset();
      captions.reset(film.captions ?? []);
      sounds.reset(film.audio ?? [], inFile && film.kind === 'file' ? (film.file ?? film.url) : null);
    },
    suit: (film, here) => suited(film, { here }),
    suited({ sound, mute, app }) {
      sounds.usualIs(sound);
      const player = app && phone.screen();
      if (player) {
        sounds.streamHas(player.sounds());
        captions.found('app', captionsIn(app, showing.get().opened?.captions ?? []));
      }
      if (mute) said(t('This browser can’t play this film’s sound: it’s {mute}', { mute }));
    },
  });
  const picture = (of: typeof seenPicture) =>
    of(parts.box, showing.screen()?.picture() ?? null, showing.get().on !== 'youtube' && 'fill' in parts.box.dataset);
  const act = createAct({ client, engine, live: () => movie.get().live });
  const small = createSmallWindow(parts.video, native.pip, (on) => {
    captions.smallWindow(on);
    movie.set({ small: on });
  });
  const strain = createStrain(timers, () => showing.struggles());
  const sleep = createSleep(() => {
    act({ do: 'pause' });
    said(t('Sleep timer paused playback'));
  }, timers.now);
  const system = createSystem(native, (button) => {
    const cmd = commandOf(button);
    if (cmd) act(cmd);
    else loudness.hush(button.do === 'hush');
  });

  // ---- Keeping it all in step ----

  function roomSaid() {
    if (stopped) return;
    now.set({ view: client.view(), film: client.film(), queue: client.queue(), online: client.online() });
    if (!companion) showing.look();
    engine.look();
    look();
  }

  let stopCaption: (() => void) | null = null;
  /** Each caption comes and goes at its own moment, not at the next look. */
  function drawCaptions(time: Secs, rate: number) {
    stopCaption?.();
    stopCaption = null;
    const next = captions.tick(time);
    const wait = rate ? ((next - time) / rate) * 1000 : Number.POSITIVE_INFINITY;
    if (wait < LOOK_MS)
      stopCaption = timers.after(Math.max(10, wait), () => !stopped && drawCaptions(showing.time(), rate));
  }

  /** What the page shows, from what each part says. */
  function look() {
    if (stopped) return;
    handover.look();
    const v = client.view();
    const s = showing.get();
    const screen = showing.screen();
    const at = screen?.read();
    const live = Boolean(at?.free);
    const length = v?.length ?? at?.length ?? null;
    const time = live && at ? at.time : showing.time();
    const running = Boolean(v?.running) && !engine.pausedHere();
    const film = client.film();
    const known = movie.get().qualities;
    const q = s.on === 'video' ? video.qualities() : NO_QUALITIES;
    const { role, watching } = share.state.get();
    movie.set({
      ...s,
      film: s.film ?? film,
      tap: screen?.tap() ?? null,
      loading: s.stage === 'on' && Boolean(v?.playing) && (at ? !at.ready && !at.ended : !v?.running),
      covered: s.on === 'youtube' ? youtube.covered() : at !== undefined && !showing.arrived(at, running && !live),
      live,
      pausedHere: engine.pausedHere(),
      qualities: q.now === known.now && q.list.length === known.list.length ? known : q,
      sharing: role === 'host' ? watching : null,
    });
    const loaded = screen?.loaded() ?? [];
    const before = clock.get().loaded;
    clock.set({ time, length, running, loaded: sameRanges(loaded, before) ? before : loaded });
    sounds.follow(s.on === 'tv' ? undefined : at); // a TV sounds by itself
    drawCaptions(time, running && v ? v.rate : 0);
    const where = alone ? undefined : room.room.get()?.name;
    system.show(film && v && !companion ? nowPlaying(film, movie.get(), clock.get(), v.rate, where) : null);
  }

  let looks = 0;
  const everySoOften = setInterval(() => {
    look();
    const v = client.view();
    if (!v) return;
    sleep.look({ running: v.playing, pos: client.position(), length: v.length });
    looks += 1;
    if (document.hidden) return strain.reset(); // out of sight nothing is drawn, and that's no trouble
    if (looks % 4 || showing.get().on !== 'video') return;
    const lack = whatLacks(parts.video);
    if (lack) showing.lacks(lack);
    const streams = video.streamSounds();
    if (streams.list.length > 1) sounds.streamHas({ ...streams, pick: video.setStreamSound });
    if (clock.get().running) strain.look(parts.video);
  }, LOOK_MS);

  // ---- The browser around it ----

  const ends = new AbortController();
  const touched = () => {
    video.tapped();
    youtube.tapped();
    loudness.again();
  };
  watchWindow({ touched, woke: client.woke, seen: engine.look }, ends.signal);
  parts.video.addEventListener('loadeddata', sounds.loaded, { signal: ends.signal });
  const offTv = tv?.state.subscribe(() => {
    showing.moved();
    loudness.again();
  });
  const disconnect = connectPlayback(room, client, timers);
  loudness.again();

  return {
    /** Where the film is. Put it on the page, and move it when the page changes. */
    box: parts.box,
    room: now as Readable<RoomNow>,
    movie: movie as Readable<Movie>,
    clock: clock as Readable<FilmClock>,
    volume: loudness.state as Readable<{ level: number; muted: boolean }>,
    setVolume: loudness.setLevel,
    setMuted: loudness.setMuted,
    /** 0 to 1: how much of the film's sound is left while someone talks. */
    duck: loudness.duck,
    /** This device drops the film's frames: ease off on everything else. */
    strain: strain.state as Readable<boolean>,
    costly: handover.costly as Readable<boolean>, // every picture the browser decodes costs this device too much
    captions: {
      state: captionState as Readable<CaptionState>,
      pick: captions.pick,
      addOwn: captions.addOwn,
      setDelay: captions.setDelay,
    },
    sounds: {
      state: soundState as Readable<SoundState>,
      look: sounds.look,
      pick: sounds.pick,
      addOwn: sounds.addOwn,
      removeOwn: sounds.removeOwn,
      setDelay: sounds.setDelay,
    },
    sleep: { state: sleep.state as Readable<ReturnType<typeof sleep.state.get>>, set: sleep.set, left: sleep.left },
    tv,
    /** This device's id among the people here. */
    me: () => room.me.get(),

    do: act,
    /** Changes the queue, or puts a film on. false: there was no connection. */
    ask: client.ask,
    takeAlong: client.takeAlong,
    /** Seconds into the film, right now. */
    time: (): Secs => showing.time(),
    seek: (to: Secs) => act({ do: 'seek', to }),
    /** Try the film again. */
    again: showing.again,
    async toggleSmall() {
      const why = showing.get().on === 'youtube' && !native.pip ? 'youtube' : await small.toggle();
      if (why) said(smallRefusal(why));
    },
    setQuality: video.setQuality,
    /** For sound that comes late, over Bluetooth: this device's picture runs so far ahead. */
    ahead: {
      get: () => ahead,
      set(secs: Secs) {
        ahead = secs;
        keep.set('ahead', secs ? String(secs) : null);
        engine.look();
      },
    },
    /** Share a film from this device. */
    share(next: File) {
      file = next;
      client.ask({ do: 'share', title: next.name.replace(/\.[^.]+$/, '') });
    },
    /** A phone beside the screen the film is on shows no film of its own. */
    setCompanion(on: boolean) {
      if (companion === on) return;
      companion = on;
      if (on) showing.stop();
      roomSaid();
    },
    /** What of the film's own picture is seen, without the bars beside it. */
    picture: () => picture(seenPicture),
    stop() {
      stopped = true;
      ends.abort();
      clearInterval(everySoOften);
      stopCaption?.();
      offTv?.();
      disconnect();
      showing.end();
      sounds.stop();
      small.stop();
      strain.stop();
      system.stop();
      engine.stop();
      video.destroy();
      phone.destroy();
      youtube.destroy();
      parts.box.remove();
    },
  };
}
export type Player = ReturnType<typeof createPlayer>;
