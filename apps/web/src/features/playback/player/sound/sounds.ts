// Which sound this person hears. It's only ever theirs: the room is never told.
// The film's usual sound, another track inside its file, a file that goes with
// it, or one from this device.
import type { DriverState, Secs } from '@sang/sync';
import { browserCan, soundPieces } from '../inside/plan.ts';
import { followFilm } from './follow.ts';
import { type FileSource, type MediaTools, webTools } from './tools.ts';
import {
  canPlaySound,
  type FileTrack,
  isSameLanguage,
  listTracks,
  switchNative,
  trackIn,
  usualTrack,
} from './tracks.ts';

export interface SoundChoice {
  id: string;
  label: string;
  language?: string;
  own?: boolean;
}
export interface SoundState {
  list: SoundChoice[];
  /** null: the film's usual sound. */
  on: string | null;
  /** What the usual sound is, when the file says so. */
  usual: string | null;
  /** 'none': this film's file can't be looked into. */
  tracks: 'none' | 'unknown' | 'looking' | 'known' | 'failed';
  /** Seconds this sound comes later than its file says. */
  delay: Secs;
}

export interface SoundHooks {
  changed(state: SoundState): void;
  /** The second player makes the sound now, so the film itself has to be quiet; or no longer. */
  separate(on: boolean): void;
  failed(label: string): void;
  /** A language picked once is used for the films after it. Kept for this visit. */
  language: { get(): string | null; set(code: string | null): void };
}

/** Sound tracks that another player switches by itself: a stream's, or the app's. */
export interface StreamSounds {
  list: ReadonlyArray<{ label: string; language?: string | undefined }>;
  now: number;
  pick(n: number): void;
}

type Source = SoundChoice & ({ url: string } | { track: FileTrack } | { stream: number });

export function createSounds(
  film: HTMLVideoElement,
  alt: HTMLAudioElement,
  hooks: SoundHooks,
  tools: MediaTools = webTools,
) {
  let state: SoundState = { list: [], on: null, usual: null, tracks: 'none', delay: 0 };
  let extra: Source[] = []; // files that go with the film, and this person's own
  let inside: Source[] = []; // tracks in the film's file, but for the usual one
  let all: FileTrack[] = [];
  let usual: number | null = null;
  let told: number | null = null; // the usual one, as whoever put the film on says
  let stream: StreamSounds | null = null;
  let file: FileSource | null = null; // where the film's file is read from
  let ownUrl: string | null = null;
  let undo: (() => void) | null = null; // puts the usual sound back
  let separate = false;
  let run = 0; // goes up with each film
  const delays = new Map<string, Secs>();

  const set = (patch: Partial<SoundState>) => {
    state = { ...state, ...patch };
    hooks.changed(state);
  };
  const sources = () => [...extra, ...inside];
  const relist = () =>
    set({
      list: sources().map(({ id, label, language, own }) => ({
        id,
        label,
        ...(language ? { language } : {}),
        ...(own ? { own } : {}),
      })),
    });
  const setSeparate = (on: boolean) => {
    if (separate !== on) {
      separate = on;
      hooks.separate(on);
    }
  };

  function usualAgain() {
    const back = undo;
    undo = null;
    back?.();
    setSeparate(false);
  }

  function playFile(url: string, label: string) {
    alt.src = url;
    const bad = () => {
      alt.removeEventListener('error', bad);
      if (undo) {
        void pick(null);
        hooks.failed(label);
      }
    };
    alt.addEventListener('error', bad);
    undo = () => {
      alt.removeEventListener('error', bad);
      alt.pause();
      alt.removeAttribute('src');
      alt.load();
    };
    setSeparate(true);
  }

  function playTrack(track: FileTrack) {
    const here = all.indexOf(track);
    if (switchNative(film, here, all.length)) {
      undo = () => {
        switchNative(
          film,
          Math.max(
            0,
            all.findIndex((t) => t.number === usual),
          ),
          all.length,
        );
      };
      return;
    }
    if (!file) return;
    const failed = (error: unknown) => {
      console.warn('Sound track:', error);
      undo = null;
      void pick(null);
      hooks.failed(track.label);
    };
    const sound = soundPieces({ number: track.number, exact: track.codec }, browserCan());
    if (!sound) {
      failed('This browser takes no sound in pieces');
      return;
    }
    alt.currentTime = Math.max(0, film.currentTime - state.delay);
    let stop: (() => void) | null = null;
    let over = false;
    undo = () => {
      over = true;
      stop?.();
    };
    const from = file;
    tools.pieces().then(({ feedPieces }) => {
      if (over) return;
      stop = feedPieces(alt, {
        source: from,
        tools,
        picture: null,
        sound,
        length: Number.isFinite(film.duration) ? film.duration : null,
        ready: () => setSeparate(true), // until now the usual sound went on
        failed,
      });
    }, failed);
  }

  function pick(id: string | null, byHand = false) {
    const s = sources().find((x) => x.id === id) ?? null;
    usualAgain();
    if (byHand) hooks.language.set(s?.language ?? null);
    set({ on: s?.id ?? null, delay: s ? (delays.get(s.id) ?? 0) : 0 });
    if (!s) return;
    if ('url' in s) playFile(s.url, s.label);
    else if ('track' in s) playTrack(s.track);
    else {
      const was = stream?.now ?? 0;
      stream?.pick(s.stream);
      undo = () => stream?.pick(was);
    }
  }

  /** The language picked on an earlier film, if this one has it. */
  function asBefore() {
    const language = hooks.language.get();
    if (isSameLanguage(all.find((t) => t.number === usual)?.language, language)) return; // they hear it already
    const wanted = trackIn(
      sources().map((s) => ({ ...s, language: s.language ?? 'und' })),
      language,
    );
    if (wanted && state.on === null) pick(wanted.id);
  }

  const self = {
    state: () => state,
    separate: () => separate,
    /** Another film. `read`: where its file can be read from, null when it can't. */
    reset(files: ReadonlyArray<{ label: string; url: string; language?: string }>, read: FileSource | null) {
      run += 1;
      usualAgain();
      if (ownUrl) URL.revokeObjectURL(ownUrl);
      ownUrl = null;
      delays.clear();
      file = read;
      extra = files.map((f, i) => ({ id: `file-${i}`, ...f }));
      inside = [];
      all = [];
      usual = told = null;
      stream = null;
      state = { list: [], on: null, usual: null, tracks: read ? 'unknown' : 'none', delay: 0 };
      relist();
      asBefore();
    },
    /** The film itself sounds this track of its file. */
    usualIs(number: number | null) {
      told = number;
    },
    /** Reads which tracks the film's file has, once. Needs the film to have loaded. */
    async look(): Promise<void> {
      if (!file || state.tracks !== 'unknown' || !film.readyState) return;
      const me = run;
      set({ tracks: 'looking' });
      const found = await listTracks(file, tools).catch(() => null);
      if (me !== run) return;
      if (!found) {
        set({ tracks: 'failed' });
        return;
      }
      const native = (film as unknown as { audioTracks?: ArrayLike<{ enabled: boolean }> }).audioTracks;
      const on = native?.length === found.length ? Array.from(native).findIndex((t) => t.enabled) : -1;
      all = found;
      usual = told ?? found[on]?.number ?? usualTrack(found, canPlaySound);
      inside = found
        .filter((t) => t.number !== usual)
        .map((track) => ({ id: `in-${track.number}`, label: track.label, language: track.language, track }));
      const main = found.find((t) => t.number === usual);
      set({ tracks: 'known', usual: main && found.length > 1 && main.language !== 'und' ? main.label : null });
      relist();
      asBefore();
    },
    /** A film that has loaded, when a language was picked before: look for it by itself. */
    loaded() {
      if (hooks.language.get()) void self.look();
    },
    streamHas(next: StreamSounds) {
      const known = stream?.list.length === next.list.length;
      stream = next;
      if (known || next.list.length < 2) return;
      inside = next.list.flatMap((t, i): Source[] =>
        i === next.now
          ? []
          : [{ id: `stream-${i}`, label: t.label, ...(t.language ? { language: t.language } : {}), stream: i }],
      );
      set({ tracks: 'known', usual: next.list[next.now]?.label ?? null });
      relist();
      asBefore();
    },
    pick: (id: string | null) => pick(id, true),
    /** A sound file from this device. It stays here. */
    addOwn(name: string, blob: Blob) {
      if (state.on === 'own') pick(null);
      if (ownUrl) URL.revokeObjectURL(ownUrl);
      ownUrl = URL.createObjectURL(blob);
      delays.delete('own');
      extra = [
        ...extra.filter((s) => s.id !== 'own'),
        { id: 'own', label: name.replace(/\.[^.]+$/, '').slice(0, 48) || 'My sound', own: true, url: ownUrl },
      ];
      relist();
      pick('own');
    },
    removeOwn() {
      if (state.on === 'own') pick(null);
      if (ownUrl) URL.revokeObjectURL(ownUrl);
      ownUrl = null;
      extra = extra.filter((s) => s.id !== 'own');
      relist();
    },
    setDelay(delay: Secs) {
      if (!state.on) return;
      const clean = Math.round(delay * 100) / 100;
      delays.set(state.on, clean);
      set({ delay: clean });
    },
    /** Call a few times a second, and whenever the film starts, stops or jumps. */
    follow(now: Pick<DriverState, 'time' | 'paused' | 'ready' | 'seeking' | 'rate' | 'ended'>) {
      if (separate)
        followFilm(
          alt,
          { time: now.time, rate: now.rate, going: !now.paused && now.ready && !now.seeking && !now.ended },
          state.delay,
        );
    },
    stop() {
      self.reset([], null);
    },
  };
  return self;
}
export type Sounds = ReturnType<typeof createSounds>;
