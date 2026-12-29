// Caption files, read here and drawn by the page. That way size, timing and a
// person's own file work the same on every kind of film, YouTube included.
import type { Secs } from '@sang/sync';

export interface Cue {
  from: Secs;
  to: Secs;
  /** Lines, with nothing but text in them. */
  text: string;
}

/** Most files are UTF-8. Older ones aren't, and don't say so. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/;
const LINE = new RegExp(`${TIME.source}\\s*-->\\s*${TIME.source}`);

function seconds(m: RegExpMatchArray, at: number): Secs {
  const [h, min, s, frac] = [m[at], m[at + 1], m[at + 2], m[at + 3]];
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s) + (frac ? Number(`0.${frac}`) : 0);
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '', rlm: '', quot: '"', apos: '’' };
/** Text only: no tags, no styling codes. */
function plain(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (all, name: string) => {
      if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? all;
      const code = name[1]?.toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

/** .vtt and .srt: a line of times, then text up to an empty line. */
function readBlocks(text: string): Cue[] {
  const cues: Cue[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(LINE);
    if (!m) continue;
    const said: string[] = [];
    while (i + 1 < lines.length && lines[i + 1]!.trim() && !LINE.test(lines[i + 1]!)) said.push(lines[++i]!);
    // The next cue's number, when there's no empty line before it.
    if (LINE.test(lines[i + 1] ?? '') && /^\d+$/.test(said.at(-1)?.trim() ?? '')) said.pop();
    cues.push({ from: seconds(m, 1), to: seconds(m, 5), text: plain(said.join('\n')) });
  }
  return cues;
}

/** .ass and .ssa: the words only, not where or how they'd be drawn. */
function readAss(text: string): Cue[] {
  const cues: Cue[] = [];
  let fields: string[] = [];
  let events = false;
  for (const line of text.split('\n')) {
    if (/^\s*\[/.test(line)) events = /^\s*\[events\]/i.test(line);
    else if (events && /^format:/i.test(line)) fields = line.slice(7).split(',').map((f) => f.trim().toLowerCase());
    else if (events && /^dialogue:/i.test(line) && fields.length) {
      const parts = line.slice(9).split(',');
      const said = parts.slice(fields.length - 1).join(',');           // the text is last, and may hold commas
      const time = (name: string) => parts[fields.indexOf(name)]?.match(TIME);
      const [from, to] = [time('start'), time('end')];
      if (!from || !to || /\{[^}]*\\p[1-9]/.test(said)) continue;     // a drawing, not words
      cues.push({ from: seconds(from, 1), to: seconds(to, 1), text: plain(said.replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ')) });
    }
  }
  return cues;
}

/** Every caption in the file, in order. Empty when it isn't a caption file. */
export function readCaptions(file: Uint8Array | string): Cue[] {
  const text = (typeof file === 'string' ? file : decodeText(file)).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues = /^\s*\[script info\]/i.test(text) ? readAss(text) : readBlocks(text);
  return cues.filter((c) => c.text && c.to > c.from).sort((a, b) => a.from - b.from);
}

/** What's said at a moment, and when that changes. */
export function createCueFinder(cues: readonly Cue[]) {
  const longest = cues.reduce((most, c) => Math.max(most, c.to - c.from), 0);
  /** How many start at or before `t`. */
  const upTo = (t: Secs): number => {
    let [lo, hi] = [0, cues.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid]!.from <= t) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  return {
    at(t: Secs): string[] {
      const out: string[] = [];
      for (let i = upTo(t) - 1; i >= 0 && cues[i]!.from > t - longest - 0.001; i--) if (cues[i]!.to > t) out.unshift(cues[i]!.text);
      return out;
    },
    /** The next moment something appears or goes. Infinity: nothing more. */
    next(t: Secs): Secs {
      const n = upTo(t);
      let soonest = cues[n]?.from ?? Infinity;
      for (let i = n - 1; i >= 0 && cues[i]!.from > t - longest - 0.001; i--) if (cues[i]!.to > t) soonest = Math.min(soonest, cues[i]!.to);
      return soonest;
    },
  };
}

// ---------- What a person can choose from ----------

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
  load(url: string): Promise<Uint8Array>;
  /** It couldn't be read. */
  failed(label: string): void;
  /** YouTube draws its own. */
  youtube(language: string | null): void;
}

interface Source extends CaptionChoice {
  url?: string;
  cues?: Cue[];
  /** Inside a stream: the browser reads it. */
  track?: TextTrack;
  /** YouTube's own. */
  yt?: string;
}

export function createCaptions(hooks: CaptionHooks, el: HTMLVideoElement | null = null) {
  let sources: Source[] = [];
  let state: CaptionState = { list: [], on: null, lines: [], delay: 0, loading: false };
  let finder: ReturnType<typeof createCueFinder> | null = null;
  let track: TextTrack | null = null;
  let own = 0;
  let mirror: TextTrack | null = null;         // the same cues for the system's own small window, which shows no page
  let small = false;

  const set = (patch: Partial<CaptionState>) => {
    const next = { ...state, ...patch };
    if (next.lines.join('\u0000') === state.lines.join('\u0000')) next.lines = state.lines;
    if ((Object.keys(next) as Array<keyof CaptionState>).every((k) => next[k] === state[k])) return;
    state = next;
    hooks.changed(state);
  };
  const relist = () => set({ list: sources.map(({ id, label, language, own: mine }) => ({ id, label, ...(language ? { language } : {}), ...(mine ? { own: true } : {}) })) });
  const cuesNow = () => sources.find((s) => s.id === state.on)?.cues ?? null;

  const fromTrack = () => set({ lines: [...(track?.activeCues ?? [])].map((c) => plain((c as VTTCue).text)).filter(Boolean) });
  function letGo() {
    track?.removeEventListener('cuechange', fromTrack);
    if (track) track.mode = 'disabled';
    track = null;
    finder = null;
  }

  function fillMirror() {
    if (!mirror && !(small && el)) return;
    mirror ??= el!.addTextTrack('subtitles', 'Sang');
    mirror.mode = 'hidden';
    for (const c of [...(mirror.cues ?? [])]) mirror.removeCue(c);
    if (small) for (const c of cuesNow() ?? []) mirror.addCue(new VTTCue(Math.max(0, c.from + state.delay), Math.max(0, c.to + state.delay), c.text));
    mirror.mode = small && cuesNow() ? 'showing' : 'disabled';
    if (track) track.mode = small ? 'showing' : 'hidden';
  }

  async function pick(id: string | null) {
    letGo();
    const source = sources.find((s) => s.id === id) ?? null;
    set({ on: source?.id ?? null, lines: [], loading: false });
    hooks.youtube(source?.yt ?? null);
    if (source?.track) {
      track = source.track;
      track.mode = 'hidden';
      track.addEventListener('cuechange', fromTrack);
      fromTrack();
    } else if (source?.url && !source.cues) {
      set({ loading: true });
      try {
        source.cues = readCaptions(await hooks.load(source.url));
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
      relist();
      hooks.changed(state);
      fillMirror();
    },
    /** What a stream or YouTube says it has. */
    found(kind: 'yt' | 'in', list: ReadonlyArray<{ label: string; language?: string; track?: TextTrack }>) {
      const rest = sources.filter((s) => !s.id.startsWith(`${kind}-`));
      sources = [...rest, ...list.map((c, i) => ({
        id: `${kind}-${c.language ?? i}`, label: c.label, ...(c.language ? { language: c.language } : {}), ...(c.track ? { track: c.track } : {}), ...(kind === 'yt' ? { yt: c.language ?? '' } : {}),
      }))];
      relist();
      if (state.on && !sources.some((s) => s.id === state.on)) void pick(null);
    },
    /** A file from this device. It stays here. */
    addOwn(name: string, bytes: Uint8Array): boolean {
      const cues = readCaptions(bytes);
      if (!cues.length) return false;
      const id = `own-${++own}`;
      sources = [...sources, { id, label: name.replace(/\.[^.]+$/, '').slice(0, 36) || 'My captions', own: true, cues }];
      relist();
      void pick(id);
      return true;
    },
    pick,
    setDelay(delay: Secs) { set({ delay: Math.round(delay * 10) / 10 }); fillMirror(); },
    /** Call as the film moves. Gives the film's second at which it should be called again. */
    tick(time: Secs): Secs {
      if (!finder) return Infinity;
      const t = time - state.delay;
      set({ lines: finder.at(t) });
      return finder.next(t) + state.delay;
    },
    /** The film is in the system's own small window, or back. */
    smallWindow(on: boolean) { small = on; fillMirror(); },
  };
  return self;
}
export type Captions = ReturnType<typeof createCaptions>;
