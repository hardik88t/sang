import type { Film } from '@sang/protocol';
import type { Driver, FollowLimits, Secs } from '@sang/sync';
import type { Size } from './box.ts';
import { type Reason, reasonText } from './reasons.ts';

export type Range = readonly [from: Secs, to: Secs];

export interface CaptionFile {
  label: string;
  url: string;
  /** Two or three letters: en, hi, spa. */
  language?: string;
}
export interface SoundFile {
  label: string;
  url: string;
  language?: string;
}
export interface Chapter {
  at: Secs;
  title: string;
}

/** A film that can be played here: its address is this person's own, and may stop working. */
export interface Opened {
  key: string;
  title: string;
  kind: 'file' | 'hls' | 'youtube';
  /** For YouTube: the video's id. */
  url: string;
  /** The file itself, when it's on this device. */
  file?: Blob;
  version?: string;
  length?: Secs | null;
  /** Until when the address works, in ms since 1970. */
  expires?: number;
  mime?: string;
  /** Browsers may not play it as it is: look inside before it goes on. */
  check?: boolean;
  captions?: CaptionFile[];
  audio?: SoundFile[];
  chapters?: Chapter[];
  poster?: string | null;
}

/** Where films come from: the Library, or this device. */
export interface FilmSource {
  /** `progress`: it's being made ready on this device, 0 to 100. */
  open(film: Film, how: { signal: AbortSignal; progress(pct: number): void }): Promise<Opened>;
  /** A new address for the same film. */
  renew?(film: Opened): Promise<{ url: string; expires?: number }>;
  /** It can't be played on this device. */
  unable?(film: Film, why: Reason): void;
  /** The address a TV can fetch it from. */
  forTv?(film: Opened): Promise<{ url: string; type: string }>;
}

/** Why a film couldn't be opened. `message` is for the person. */
export class CannotOpen extends Error {
  readonly why: Reason;
  constructor(why: Reason, message: string = reasonText(why)) {
    super(message);
    this.why = why;
  }
}

/** What a player tells whoever runs it. */
export interface ScreenHooks {
  /** How close it keeps to the room. */
  limits?: FollowLimits;
  /** Something about it is different: look again. */
  changed(): void;
  /** It gave up. */
  failed(why: Reason): void;
  /** Paused or played by something else than Sang: a phone call, a headset, the system's own window. */
  outside(did: 'pause' | 'play'): void;
  /** Its address stopped working: a new one, or null when there's none. */
  renew?(): Promise<string | null>;
}

export interface Screen extends Driver {
  /** The browser won't play without a tap ('all'), or only without sound ('sound'). */
  tap(): 'sound' | 'all' | null;
  /** Someone touched the page: now it may. */
  tapped(): void;
  sound(volume: number, muted: boolean): void;
  /** What's loaded. */
  loaded(): Range[];
  /** The picture's own size. null: not known yet. */
  picture(): Size | null;
  /** Let go of the film. */
  clear(): void;
}
