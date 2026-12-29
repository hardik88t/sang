import type { Film, PlaybackState, PlayCommand, QueueState } from '@sang/protocol';
import type { Secs } from '@sang/sync';
import type { Showing } from './showing.ts';
import type { Range } from './types.ts';
import type { Quality } from './video.ts';

/** What the room says, with what was just pressed here. */
export interface RoomNow {
  view: PlaybackState | null;
  film: Film | null;
  queue: QueueState | null;
  online: boolean;
}

/** The film on this device. */
export interface Movie extends Showing {
  /** The browser waits for a tap: before it plays at all, or before it gives sound. */
  tap: 'sound' | 'all' | null;
  /** The film should be moving and isn't: it loads. */
  loading: boolean;
  /** Its first picture here isn't the one the room is at, or YouTube shows its own buttons still. */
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

export interface FilmClock {
  time: Secs;
  length: Secs | null;
  /** What the player has loaded. */
  loaded: Range[];
  running: boolean;
}

export type PlayerCommand =
  | Exclude<PlayCommand, { do: 'back' }>
  | { do: 'toggle' }
  /** So many seconds on, or back. */
  | { do: 'by'; secs: Secs }
  | { do: 'next' };

export const NO_QUALITIES: Movie['qualities'] = { list: [], now: -1 };
export const NO_MOVIE: Movie = {
  stage: 'none',
  on: 'none',
  film: null,
  opened: null,
  pct: null,
  failed: null,
  mute: null,
  tap: null,
  loading: false,
  covered: false,
  live: false,
  pausedHere: false,
  qualities: NO_QUALITIES,
  small: false,
  sharing: null,
};

/** Small things kept on this device. */
export interface Keep {
  get(name: string): string | null;
  set(name: string, value: string | null): void;
}
