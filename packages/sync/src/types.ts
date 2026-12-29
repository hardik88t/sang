// What the room and its devices say to each other about playback.
// Times marked Ms are room time: the room's own clock, in milliseconds.

export type Ms = number;
export type Secs = number;

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const QUEUE_MAX = 50;

/** A video someone can ask for: `key` says where it is (yt:…, drive:…, url:…). */
export interface Item {
  key: string;
  title: string;
}

/** An item in the room's queue. `id` is its own, so the same video can be in it twice. */
export interface QueueItem extends Item {
  id: string;
  /** Who added it. */
  by?: string;
}

/** A video that has been opened. The rules read only these fields; the rest is for the player. */
export interface Film extends Item {
  length?: Secs | null;
  /** A copy that stopped partway: there's nothing after this second. */
  until?: Secs | null;
  /** Shared from a device: that device's id. */
  host?: string;
  [more: string]: unknown;
}

/** Why a device isn't ready: loading, waiting for a tap, making its own copy, or unable to play. */
export type NotReady = 'load' | 'tap' | 'prepare' | 'no';

export interface Waiting {
  id: string;
  name: string;
  why: NotReady;
  pct?: number;
}

export interface Who {
  id: string;
  name: string;
}

/** Where the film is: `pos` at room time `at`, moving at `rate` while `running`. `at` can be a moment ahead. */
export interface Timeline {
  pos: Secs;
  at: Ms;
  rate: number;
  running: boolean;
}

export interface PlaybackView extends Timeline {
  /** Goes up with every change. */
  rev: number;
  /** Goes up with every film put on. What's said about an older turn is ignored. */
  turn: number;
  /** Goes up with every film and every jump: each device says when it's ready for it. */
  cue: number;
  /** Someone pressed play. The film moves once `running` is true too. */
  playing: boolean;
  /** It reached its end and nothing came after. */
  over: boolean;
  waiting: Waiting[];
  /** Their device can't play this film. Nobody waits for them. */
  unable: Who[];
  hold: Who | null;
  boost: Who | null;
  /** The room stopped because this person's connection was lost. */
  pausedFor: string | null;
  length: Secs | null;
  opening: { title: string; by: string } | null;
}

export interface QueueView {
  rev: number;
  now: QueueItem | null;
  items: QueueItem[];
  earlier: QueueItem[];
}

export type PlayCommand =
  | { do: 'play'; from?: Secs }
  | { do: 'pause' }
  | { do: 'seek'; to: Secs }
  | { do: 'rate'; rate: number }
  | { do: 'boost'; on: boolean }
  | { do: 'hold' }
  | { do: 'release' }
  | { do: 'force' }
  /** Back after being cut off: this device got here by itself. It counts when nobody else is watching. */
  | { do: 'back'; to: Secs };

export type QueueCommand =
  | { do: 'put'; item: Item; pos?: Secs; play?: boolean; queue?: { items: Item[]; earlier: Item[]; name?: string } }
  | { do: 'next' }
  | { do: 'jump'; item: string }
  | { do: 'add'; items: Item[]; first?: boolean; name?: string }
  | { do: 'move'; item: string; before: string | null }
  | { do: 'remove'; item: string }
  | { do: 'clear' }
  | { do: 'share'; title: string; length?: Secs | null }
  | { do: 'unshare' };

/** From a device to the room. `when`: the room time the button was pressed. */
export type ToRoom =
  | { t: 'pb.cmd'; id: number; turn: number; when: Ms; cmd: PlayCommand }
  | { t: 'q.cmd'; id: number; turn: number; cmd: QueueCommand }
  | { t: 'pb.ready'; cue: number; ready: boolean; why?: NotReady; pct?: number }
  | { t: 'pb.ended'; turn: number }
  | { t: 'pb.length'; turn: number; secs: Secs }
  /** Setting up the direct way between who shares a film and who watches it. Only those two ever see it. */
  | { t: 'pb.peer'; to: string; data: unknown }
  | { t: 'time'; a: Ms; rtt?: number };

/** From the room to a device. */
export type ToDevice =
  | ({ t: 'pb'; now: Ms } & PlaybackView)
  | { t: 'pb.film'; turn: number; film: Film | null }
  | ({ t: 'q' } & QueueView)
  /** The answer to a button; `no` says why it didn't happen. id 0: a video asked for earlier didn't open. */
  | { t: 'pb.ack'; id: number; no?: string }
  | { t: 'pb.peer'; from: string; data: unknown }
  | { t: 'time'; a: Ms; b: Ms };

export function positionAt(t: Timeline, now: Ms, length: Secs | null = null): Secs {
  const pos = t.running ? t.pos + (Math.max(0, now - t.at) / 1000) * t.rate : t.pos;
  return Math.max(0, length ? Math.min(length, pos) : pos);
}
