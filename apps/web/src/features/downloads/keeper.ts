import type { Readable } from '@sang/kit';
import type { FilmInfo, KnownFilm, SavedFilm } from './wire.ts';

export type { FilmInfo, KnownFilm, SavedFilm };

export interface Playing {
  /** An address of this device's own. */
  url: string;
  /** The player is done with it. */
  leave(): void;
}
export interface ToPlay {
  key: string;
  version: string;
  film: FilmInfo;
  /** Where the film is on the internet. */
  url: string;
  room: string | null;
  who: string;
}

/** What someone chose in Settings and on Downloads. */
export interface KeepRules {
  /** Films nobody watched for a week go by themselves. */
  tidy: boolean;
  wifiOnly: boolean;
}

/** Whoever keeps films on this device: the browser, or the Android app. */
export interface Keeper {
  /** Null until it has looked. */
  films: Readable<readonly SavedFilm[] | null>;
  /** Looks what's here, and goes on with the downloads. */
  start(): void;
  /** Null when it can't play from here within `ms`. */
  play(film: ToPlay, ms: number): Promise<Playing | null>;
  /** Downloads it, or carries on, or keeps what's here already. */
  keep(film: { key: string; film: KnownFilm | null; room: string | null; who: string }): void;
  pause(key: string): void;
  /** On after a pause. One that's only watched doesn't become a download by it. */
  resume(key: string): void;
  remove(key: string, who: string): Promise<void>;
  /** Puts a film that's all here outside Sang, as a file. Says where it is or goes to, or null when it can't. */
  toFile(key: string, name: string): Promise<string | null>;
  /** Bytes left on this device, or null when it doesn't say. */
  free(): Promise<number | null>;
  rule(rules: KeepRules): void;
  /** The connection or the space may be back. */
  poke(): void;
}
