// Captions are read here and drawn by the page: size, timing and a person's own file work the same on every kind
// of film.

import type { Secs } from '@sang/sync';
import { t } from '@sang/words';
import { type Cue, createCueFinder, cuesOf, type Heard, plain, readCaptions, withHeard } from './read.ts';

export interface CaptionChoice {
  id: string;
  label: string;
  language?: string;
  /** From this person's own device. */
  own?: boolean;
}

export interface CaptionState {
  list: CaptionChoice[];
  /** The one that's on. null: off. */
  on: string | null;
  /** What to draw now. */
  lines: string[];
  /** Seconds later than the file says (or earlier, below 0). */
  delay: Secs;
  loading: boolean;
}

export interface CaptionHooks {
  changed(state: CaptionState): void;
  load?(url: string): Promise<Uint8Array>;
  /** It couldn't be read. */
  failed(label: string): void;
  /** YouTube draws its own. */
  youtube(language: string | null): void;
  /** The app's own player reads this track of the film's file. */
  app(track: number | null, delay: Secs): void;
}

interface Source extends CaptionChoice {
  url?: string;
  cues?: Cue[];
  /** Inside a stream: the browser reads it. */
  track?: TextTrack;
  /** YouTube's own. */
  yt?: string;
  /** In the film's file, read by the app: its words come with `heard`, and pictures of words it draws itself. */
  app?: number;
  heard?: Heard[];
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Captions: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export function createCaptions(hooks: CaptionHooks, el: HTMLVideoElement | null = null) {
  let sources: Source[] = [];
  let state: CaptionState = { list: [], on: null, lines: [], delay: 0, loading: false };
  let finder: ReturnType<typeof createCueFinder> | null = null;
  let track: TextTrack | null = null;
  let own = 0;
  let mirror: TextTrack | null = null; // the same cues for the system's own small window, which shows no page
  let small = false;

  const set = (patch: Partial<CaptionState>) => {
    const next = { ...state, ...patch };
    if (next.lines.join('\u0000') === state.lines.join('\u0000')) next.lines = state.lines;
    if ((Object.keys(next) as Array<keyof CaptionState>).every((k) => next[k] === state[k])) return;
    state = next;
    hooks.changed(state);
  };
  const relist = () =>
    set({
      list: sources.map(({ id, label, language, own: mine }) => ({
        id,
        label,
        ...(language ? { language } : {}),
        ...(mine ? { own: true } : {}),
      })),
    });
  const cuesNow = () => sources.find((s) => s.id === state.on)?.cues ?? null;

  const fromTrack = () =>
    set({ lines: [...(track?.activeCues ?? [])].map((c) => plain((c as VTTCue).text)).filter(Boolean) });
  function letGo() {
    track?.removeEventListener('cuechange', fromTrack);
    if (track) track.mode = 'disabled';
    track = null;
    finder = null;
  }

  function fillMirror() {
    if (!mirror && small) mirror = el?.addTextTrack('subtitles', 'Sang') ?? null;
    if (!mirror) return;
    mirror.mode = 'hidden';
    for (const c of [...(mirror.cues ?? [])]) mirror.removeCue(c);
    if (small)
      for (const c of cuesNow() ?? [])
        mirror.addCue(new VTTCue(Math.max(0, c.from + state.delay), Math.max(0, c.to + state.delay), c.text));
    mirror.mode = small && cuesNow() ? 'showing' : 'disabled';
    if (track) track.mode = small ? 'showing' : 'hidden';
  }

  async function pick(id: string | null) {
    letGo();
    const source = sources.find((s) => s.id === id) ?? null;
    set({ on: source?.id ?? null, lines: [], loading: false });
    hooks.youtube(source?.yt ?? null);
    hooks.app(source?.app ?? null, state.delay);
    if (source?.track) {
      track = source.track;
      track.mode = 'hidden';
      track.addEventListener('cuechange', fromTrack);
      fromTrack();
    } else if (source?.url && !source.cues) {
      set({ loading: true });
      try {
        source.cues = readCaptions(await (hooks.load ?? fetchBytes)(source.url));
        if (!source.cues.length) throw new Error('No captions in it');
      } catch {
        delete source.cues;
        if (state.on !== source.id) return;
        set({ on: null, loading: false });
        hooks.failed(source.label);
        return;
      }
      if (state.on !== source.id) return;
      set({ loading: false });
    }
    if (source?.cues) finder = createCueFinder(source.cues);
    fillMirror();
  }

  const self = {
    state: () => state,
    /** Another film: its own captions, and none of the last one's. */
    reset(files: ReadonlyArray<{ label: string; url: string; language?: string }>) {
      letGo();
      sources = files.map((f, i) => ({ id: `file-${i}`, ...f }));
      state = { list: [], on: null, lines: [], delay: 0, loading: false };
      hooks.youtube(null);
      hooks.app(null, 0);
      relist();
      hooks.changed(state);
      fillMirror();
    },
    /** What a stream, YouTube or the app says it has. */
    found(
      kind: 'yt' | 'in' | 'app',
      list: ReadonlyArray<{ label: string; language?: string; track?: TextTrack; app?: number }>,
    ) {
      const rest = sources.filter((s) => !s.id.startsWith(`${kind}-`));
      sources = [
        ...rest,
        ...list.map((c, i) => ({
          id: `${kind}-${c.app ?? c.language ?? i}`,
          label: c.label,
          ...(c.language ? { language: c.language } : {}),
          ...(c.track ? { track: c.track } : {}),
          ...(c.app ? { app: c.app } : {}),
          ...(kind === 'yt' ? { yt: c.language ?? '' } : {}),
        })),
      ];
      relist();
      if (state.on && !sources.some((s) => s.id === state.on)) void pick(null);
    },
    /** The app read words in the film's file. */
    heard({ track: n, from, to, text }: Heard & { track: number }) {
      const source = sources.find((s) => s.app === n);
      const said = plain(text);
      if (!source || !said) return;
      source.heard = withHeard(source.heard ?? [], { from, to, text: said });
      source.cues = cuesOf(source.heard);
      if (state.on === source.id) finder = createCueFinder(source.cues);
    },
    /** A file from this device. It stays here. */
    addOwn(name: string, bytes: Uint8Array): boolean {
      const cues = readCaptions(bytes);
      if (!cues.length) return false;
      const id = `own-${++own}`;
      sources = [
        ...sources,
        { id, label: name.replace(/\.[^.]+$/, '').slice(0, 36) || t('My captions'), own: true, cues },
      ];
      relist();
      void pick(id);
      return true;
    },
    pick,
    setDelay(delay: Secs) {
      set({ delay: Math.round(delay * 10) / 10 });
      hooks.app(sources.find((s) => s.id === state.on)?.app ?? null, state.delay);
      fillMirror();
    },
    /** Call as the film moves. Gives the film's second at which it should be called again. */
    tick(time: Secs): Secs {
      if (!finder) return Infinity;
      const t = time - state.delay;
      set({ lines: finder.at(t) });
      return finder.next(t) + state.delay;
    },
    /** The film is in the system's own small window, or back. */
    smallWindow(on: boolean) {
      small = on;
      fillMirror();
    },
  };
  return self;
}
export type Captions = ReturnType<typeof createCaptions>;
