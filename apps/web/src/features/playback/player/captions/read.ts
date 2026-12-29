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

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: '\u00a0',
  lrm: '',
  rlm: '',
  quot: '"',
  apos: '’',
};
/** Text only: no tags, no styling codes. */
export function plain(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (all, name: string) => {
      if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? all;
      const code = name[1]?.toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

/** .vtt and .srt: a line of times, then text up to an empty line. */
function readBlocks(text: string): Cue[] {
  const cues: Cue[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]?.match(LINE);
    if (!m) continue;
    const said: string[] = [];
    for (let next = lines[i + 1]; next?.trim() && !LINE.test(next); next = lines[i + 1]) {
      said.push(next);
      i += 1;
    }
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
    else if (events && /^format:/i.test(line))
      fields = line
        .slice(7)
        .split(',')
        .map((f) => f.trim().toLowerCase());
    else if (events && /^dialogue:/i.test(line) && fields.length) {
      const parts = line.slice(9).split(',');
      const said = parts.slice(fields.length - 1).join(','); // the text is last, and may hold commas
      const time = (name: string) => parts[fields.indexOf(name)]?.match(TIME);
      const [from, to] = [time('start'), time('end')];
      if (!from || !to || /\{[^}]*\\p[1-9]/.test(said)) continue; // a drawing, not words
      cues.push({
        from: seconds(from, 1),
        to: seconds(to, 1),
        text: plain(said.replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ')),
      });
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

/** Words that come one by one, in any order, and again after a jump back. Without a `to` they last until the next. */
export interface Heard {
  from: Secs;
  to?: Secs | undefined;
  text: string;
}
export const withHeard = (list: readonly Heard[], one: Heard): Heard[] =>
  [...list.filter((c) => c.from !== one.from || c.text !== one.text), one].sort((a, b) => a.from - b.from);
export const cuesOf = (list: readonly Heard[]): Cue[] =>
  list.map(({ from, to, text }, i) => ({
    from,
    to: to ?? list.slice(i + 1).find((c) => c.from > from)?.from ?? Number.POSITIVE_INFINITY,
    text,
  }));

/** What's said at a moment, and when that changes. */
export function createCueFinder(cues: readonly Cue[]) {
  const longest = cues.reduce((most, c) => Math.max(most, c.to - c.from), 0);
  /** How many start at or before `t`. */
  const upTo = (t: Secs): number => {
    let [lo, hi] = [0, cues.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((cues[mid]?.from ?? 0) <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  /** Those that are up at `t`, in order. */
  const up = (t: Secs): Cue[] => {
    const n = upTo(t);
    let first = n;
    while (first > 0 && (cues[first - 1]?.from ?? 0) > t - longest - 0.001) first -= 1;
    return cues.slice(first, n).filter((c) => c.to > t);
  };
  return {
    at: (t: Secs): string[] => up(t).map((c) => c.text),
    /** The next moment something appears or goes. Infinity: nothing more. */
    next: (t: Secs): Secs => Math.min(cues[upTo(t)]?.from ?? Number.POSITIVE_INFINITY, ...up(t).map((c) => c.to)),
  };
}
