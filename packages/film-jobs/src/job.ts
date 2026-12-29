import type { Captions } from './book.ts';
import type { Cut, Goal, Look } from './converter-contract.ts';
import type { FailureCode } from './failure.ts';
import type { File } from './file.ts';
import type { Source } from './site.ts';
import type { Format } from './sniff.ts';
import { sure } from './sure.ts';
import type { ZipFilm } from './zip.ts';

// A job is one long piece of work on a film. It goes in small steps, and what
// it has done is written down before the next one starts, so after a restart it
// carries on from there:
//
//   queued ─► running ─► done
//      ▲        │ ▲  └──► failed      (why: a code)
//      │        ▼ │
//      │      waiting                 (something was busy or dropped: it goes on at `wakeAt`)
//      └── failed, when it can go on from where it stopped
//
//   cancelled, from queued, running and waiting
//
// An end is final: a job that's done can't be cancelled, nor the other way round.

export type JobState = 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';
export const isOver = (state: JobState): boolean => state === 'done' || state === 'failed' || state === 'cancelled';

export type JobKind = 'copy' | 'shrink' | 'zip';

export type Step =
  | 'open'
  | 'carry'
  | 'pull'
  | 'inflate'
  | 'stream'
  | 'mux'
  | 'half'
  | 'look'
  | 'film'
  | 'captions'
  | 'poster'
  | 'cuts'
  | 'pieces'
  | 'sound'
  | 'join'
  | 'unpack';

/** The end of a file, fetched on its own: an MP4 may keep its index there. */
export interface Tail {
  file: File;
  at: number;
}

/** A film whose link stopped partway: what came, and what's needed to go on from there. */
export interface Half {
  /** The file as it should be: `size` is the whole. */
  file: File;
  /** How many of its objects came, from the first on. */
  came: number;
  print: string | null;
  format: Format;
  tail: Tail | null;
}

export interface CopyWork {
  kind: 'copy';
  source: Source;
  /** A device couldn't play it as it was. */
  convert: boolean;
  half: Half | null;
  // From here on: how far it is.
  format?: Format;
  print?: string | null;
  /** The site sends any part of the file, so several come at once. */
  lanes?: boolean;
  /** The file as it comes. `size` is 0 as long as nobody said it. */
  raw?: File;
  tail?: Tail | null;
  look?: Look;
  stream?: StreamWork;
  /** Why it stopped, while what came is being saved. */
  ended?: { why: FailureCode; detail: string };
  remake?: Remake;
  /** What the film is now. */
  final?: File;
}

export interface StreamWork {
  tracks: { url: string; language: string | null; title: string | null; files: File[] }[];
  /** Where the next byte comes from: `skip` bytes into this piece. */
  at: { track: number; run: number; piece: number; skip: number };
  /** The file being filled. */
  base: string | null;
  /** How many of its objects are there. */
  kept: number;
  /** Pieces that came, for the progress, and bytes. */
  done: number;
  got: number;
}

/** A film's picture and sound made again, piece by piece. */
export interface Remake {
  from: File;
  goal: Goal;
  cuts?: Cut[];
  startsAt?: number;
  pieces: File[];
  /** Null when the film is silent. */
  sound?: File | null;
  captions?: Captions[];
}

export interface ShrinkWork {
  kind: 'shrink';
  /** The film it's made from, which plays all the while. */
  of: string;
  look?: Look;
  remake: Remake;
  /** Those the film has now. */
  captions: Captions[];
  final?: File;
}

export interface ZipWork {
  kind: 'zip';
  url: string;
  films: ZipFilm[];
  next: number;
  going: { film: string; job: string }[];
  missed: number;
}

export type Work = CopyWork | ShrinkWork | ZipWork;

/** Something the converter is doing for the job. */
export interface Asked {
  id: string;
  name: string;
  out: string | null;
}

export interface Job<W extends Work = Work> {
  id: string;
  film: string;
  who: string;
  /** The zip it's part of. */
  parent: string | null;
  work: W;
  state: JobState;
  step: Step;
  pct: number;
  /** Tries that came to nothing, since it last got anywhere. */
  tries: number;
  wakeAt: number | null;
  why: FailureCode | null;
  /** For the log and the admin, never for the page. */
  detail: string | null;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  /** Counts the files and tasks it made, so each has a name of its own. */
  count: number;
  asked: Asked | null;
  /** Files it made in the film's folder. Those the film didn't end up with go. */
  made: string[];
  /** The end is written down everywhere, and everything's cleared up. */
  settled: boolean;
}

export type Ask =
  | { kind: 'copy'; source: Source; convert?: boolean; half?: Half }
  /** Into `film`, which may be `of` itself: then the small one takes its place. */
  | { kind: 'shrink'; of: string; from: File; goal: Goal; captions?: ShrinkWork['captions'] }
  | { kind: 'zip'; url: string; films: ZipFilm[] };

export function newJob({
  id,
  film,
  who,
  parent = null,
  ask,
  now,
}: {
  id: string;
  film: string;
  who: string;
  parent?: string | null;
  ask: Ask;
  now: number;
}): Job {
  const work: Work =
    ask.kind === 'copy'
      ? { kind: 'copy', source: ask.source, convert: ask.convert ?? false, half: ask.half ?? null }
      : ask.kind === 'shrink'
        ? {
            kind: 'shrink',
            of: ask.of,
            captions: ask.captions ?? [],
            remake: { from: ask.from, goal: ask.goal, pieces: [] },
          }
        : { kind: 'zip', url: ask.url, films: ask.films, next: 0, going: [], missed: 0 };
  const step: Step = ask.kind === 'zip' ? 'unpack' : ask.kind === 'shrink' ? 'look' : ask.half ? 'carry' : 'open';
  return {
    id,
    film,
    who,
    parent,
    work,
    step,
    state: 'queued',
    pct: 0,
    tries: 0,
    wakeAt: null,
    why: null,
    detail: null,
    createdAt: now,
    startedAt: null,
    endedAt: null,
    count: 0,
    asked: null,
    made: [],
    settled: false,
  };
}

const NO_USE = new Set<FailureCode>([
  'no_smaller',
  'film_gone',
  'too_long_to_fit',
  'no_length',
  'colours_unknown',
  'no_picture',
]);

/** Can a failed job go on from where it stopped, rather than start over? Only one with hours of work behind it. */
export const canGoOn = (job: Job): boolean =>
  job.state === 'failed' &&
  !NO_USE.has(sure(job.why)) &&
  job.work.kind !== 'zip' &&
  (job.work.remake?.pieces.length ?? 0) > 0;

/** What the rest of Sang is told of a job. */
export interface JobNote {
  id: string;
  film: string;
  who: string;
  parent: string | null;
  kind: JobKind;
  state: JobState;
  step: Step;
  pct: number;
  why: FailureCode | null;
  detail: string | null;
  wakeAt: number | null;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  canGoOn: boolean;
}

export const noteOf = (job: Job): JobNote => ({
  id: job.id,
  film: job.film,
  who: job.who,
  parent: job.parent,
  kind: job.work.kind,
  state: job.state,
  step: job.step,
  pct: job.pct,
  why: job.why,
  detail: job.detail,
  wakeAt: job.wakeAt,
  createdAt: job.createdAt,
  startedAt: job.startedAt,
  endedAt: job.endedAt,
  canGoOn: canGoOn(job),
});
