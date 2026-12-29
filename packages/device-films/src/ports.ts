import type { Timers } from '@sang/kit';
import type { Why } from './answer.ts';
import type { RowStore } from './ledger.ts';
import type { Answer, Disk } from './loader.ts';
import type { Row, State } from './row.ts';
import type { Runs } from './runs.ts';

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
  /** Another address for the same file. Throws `Trouble('changed')` when there's another file now. */
  address(row: Row<Film>): Promise<string>;
  get(url: string, from: number, to: number | null, signal: AbortSignal): Promise<Answer>;
  /** What the film is just became known: for whatever else has to be here to play it. */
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
