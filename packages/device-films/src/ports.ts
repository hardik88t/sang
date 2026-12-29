import type { Timers } from '@sang/kit';
import type { Head, Why } from './answer.ts';
import type { RowStore } from './ledger.ts';
import type { Row, State } from './row.ts';
import type { Runs } from './runs.ts';

export interface Answer extends Head {
  body: AsyncIterable<Uint8Array>;
}

/** One film's place on this device. */
export interface Disk {
  /** Throws `Trouble('full')` when it doesn't fit. */
  write(piece: number, at: number, bytes: Uint8Array): Promise<void>;
  read(piece: number, at: number, length: number): Promise<Uint8Array>;
  /** It's whole: it never changes again, and others may read it. */
  finish(piece: number): Promise<void>;
  drop(piece: number): Promise<void>;
}

export interface LoaderPorts {
  timers: Timers;
  disk: Disk;
  /** Where the film is now. `stale` was refused: another one, or the same when there's no other. */
  address(stale: string | null): Promise<string>;
  /** Bytes from `from` on, up to `to` or the end. */
  get(url: string, from: number, to: number | null, signal: AbortSignal): Promise<Answer>;
  /** Clears other films. False when none may go. */
  makeRoom(): Promise<boolean>;
  /** Something is different: what's here, or what's wrong. */
  changed(): void;
}

export interface Known {
  size: number | null;
  etag: string | null;
  /** The site that gave that tag. Another one, such as Sang with its own copy, has its own for the same file. */
  site: string | null;
  have: Runs;
}

/** Where the player's bytes go. */
export interface Sink {
  /** Resolves when it wants more. */
  give(bytes: Uint8Array): Promise<void>;
  /** They can't come from here: it has to ask the film's site itself, from this byte on. */
  pass(at: number): void;
}

/** Its `write` leaves a piece alone that is whole already: the row may not have said so before the browser was killed. */
export interface FilmDisk extends Disk {
  /** What was written is safe when it's done. */
  flush(): Promise<void>;
  /** Lets go of the files. The next read or write takes them up again. */
  close(): Promise<void>;
  remove(): Promise<void>;
}

/** What the server says of a film. */
export interface Found<Film> {
  version: string;
  film: Film;
  url: string;
}

export interface ShelfPorts<Film> {
  timers: Timers;
  newId(): string;
  rows: RowStore<Film>;
  /** The same one each time, for each folder. */
  disk(folder: string): FilmDisk;
  /** Deletes every folder but these. */
  clear(but: readonly string[]): Promise<void>;
  /** Asks the server for the film. Throws `Trouble`, also when it can't be saved. */
  open(key: string, room: string | null): Promise<Found<Film>>;
  /** What is known of a film now, and what of before stays: somebody else on this device may have opened it then. */
  join(before: Film | null, now: Film): Film;
  /** The same film once this person has it here no more. */
  without(film: Film, who: string): Film;
  /** Another address for the same file. Throws `Trouble('changed')` when there's another file now. */
  address(row: Row<Film>): Promise<string>;
  get(url: string, from: number, to: number | null, signal: AbortSignal): Promise<Answer>;
  /** What the film is became known, or all of it is here now: for whatever else has to be here to play it. */
  known(row: Row<Film>): void;
  news(films: readonly Saved<Film>[]): void;
}

/** A film on this device, as the pages see it. */
export interface Saved<Film> {
  key: string;
  version: string | null;
  film: Film | null;
  state: State;
  why: Why | null;
  size: number | null;
  have: Runs;
  /** Bytes a second, while it's coming. */
  speed: number;
  used: number;
  kept: boolean;
  /** Not all of it fits on this device: what has played makes room for what comes. */
  tight: boolean;
  playing: boolean;
  who: readonly string[];
}

export interface Play<Film> extends Found<Film> {
  key: string;
  room: string | null;
  who: string;
}

export interface Rules {
  /** Films nobody watched for a week go by themselves. */
  tidy: boolean;
  /** On mobile data, when films may come only over Wi-Fi: just what's about to play. */
  sparing: boolean;
}
