import type { Doing, Film, Item, NotReady, PlaybackState, QueueState, Someone, Timeline } from '@sang/protocol';
import type { Member } from '@sang/room';
import type { Said } from '@sang/words';
import { type Ms, positionAt, type Secs } from '../timeline.ts';
import { emptyQueue, type From } from './queue.ts';
import { cannot, waiting } from './waiting.ts';

/** What the room knows of one device as a player. Who it is, the room itself knows. */
export interface Seat {
  joined: Ms;
  /** It played to the end of the film on now. */
  done: boolean;
  /** How long a message to it and back takes. */
  rtt: number | null;
  /** How long its player takes to start. null: it hasn't said. */
  starts: number | null;
  /** What it last said about being ready: for which cue, and when. */
  said: { cue: number; ready: boolean; why: NotReady; pct?: number; away?: Ms; at: Ms } | null;
  /** It came in while the film ran: the room doesn't wait for it until then, or until it is in step. */
  lateUntil: Ms | null;
  /** The room went on without it, until it is ready again. */
  skipped: boolean;
  /** How the film goes there, as it said itself, and during which film. */
  doing?: { turn: number; is: Doing };
  /** Its connection is gone. How far they got is kept already. */
  away: boolean;
}

/** A film being opened. */
export interface Opening {
  id: number;
  item: Item;
  /** Whose film it is to open. */
  account: string;
  how: From;
  /** Who asked. null: the queue moved on by itself. */
  by: { id: string; account: string; name: string } | null;
  pos: Secs;
  play: boolean;
  queue: { items: Item[]; earlier: Item[]; name?: string } | null;
  since: Ms;
}

/** All there is to a room's playback. It is one plain value, so keeping it is keeping everything. */
export interface State {
  film: Film | null;
  turn: number;
  cue: number;
  cueAt: Ms;
  rev: number;
  line: Timeline;
  playing: boolean;
  over: boolean;
  hold: Someone | null;
  boost: (Someone & { before: number }) | null;
  pausedFor: string | null;
  length: Secs | null;
  opening: Opening | null;
  opens: number;
  queue: QueueState;
  items: number;
  /** Someone reached the end: it is over for all by then. */
  endAt: Ms | null;
  seats: Record<string, Seat>;
  /** When anything last happened here. A room that wasn't running can tell for how long. */
  lookedAt: Ms;
  /** The last place that was kept for the people here. */
  kept: { at: Ms; pos: Secs };
  /** What everyone was last told, to tell them only what changed. */
  told: string;
  /** And how the film goes on each device. Not there in a room kept by an older version. */
  toldDoing?: string;
}

export const start = (): State => ({
  film: null,
  turn: 0,
  cue: 0,
  cueAt: 0,
  rev: 0,
  line: { pos: 0, at: 0, rate: 1, running: false },
  playing: false,
  over: false,
  hold: null,
  boost: null,
  pausedFor: null,
  length: null,
  opening: null,
  opens: 0,
  queue: emptyQueue(),
  items: 0,
  endAt: null,
  seats: {},
  lookedAt: 0,
  kept: { at: 0, pos: 0 },
  told: '',
});

/** Someone in the room who watches, or sits beside with a phone that plays nothing. */
export interface Watcher extends Member {
  plays: boolean;
  seat: Seat;
}

/** One step: what the rules read and change, and what they leave to do. */
export interface Step {
  readonly s: State;
  readonly now: Ms;
  /** Here or held. */
  readonly people: readonly Watcher[];
  /** A line in the chat. */
  say(text: Said): void;
  /** Tells one of them that something didn't happen. */
  no(to: string, text: Said): void;
  open(what: Opening): void;
  /** Keeps how far they got, for everyone who watches or for these accounts. */
  keep(accounts?: string[]): void;
}

export const newSeat = (now: Ms, running: boolean, late: Ms, before?: Seat): Seat => ({
  joined: now,
  done: false,
  rtt: before?.rtt ?? null,
  starts: before?.starts ?? null,
  said: null,
  lateUntil: running ? now + late : null,
  skipped: false,
  away: false,
});

export const position = (s: State, now: Ms): Secs => positionAt(s.line, now, s.length);
export const watching = (people: readonly Watcher[]) => people.filter((p) => p.plays && p.here);

export function view(d: Pick<Step, 's' | 'now' | 'people'>): PlaybackState {
  const { s, people } = d;
  return {
    rev: s.rev,
    turn: s.turn,
    cue: s.cue,
    ...s.line,
    playing: s.playing,
    over: s.over,
    waiting: waiting(d),
    unable: watching(people)
      .filter((p) => cannot(s, p))
      .map(({ id, name }) => ({ id, name })),
    hold: s.hold,
    boost: s.boost && { id: s.boost.id, name: s.boost.name },
    pausedFor: s.pausedFor,
    length: s.length,
    opening: s.opening && { title: s.opening.item.title, by: s.opening.by?.name ?? '' },
  };
}

/** How the film goes on each device that plays it. What was said about another film says nothing about this one. */
export function doings({ s, people }: Pick<Step, 's' | 'people'>): Record<string, Doing> {
  const all: Record<string, Doing> = {};
  for (const p of watching(people)) {
    if (!p.seat.doing) continue;
    const { turn, is } = p.seat.doing;
    const { pct: _, slow: __, ...lasting } = is;
    all[p.id] = turn === s.turn ? is : lasting;
  }
  return all;
}
