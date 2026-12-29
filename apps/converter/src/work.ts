// What every task works with.
import type { Bucket } from './bucket.ts';
import type { Reader } from './reader.ts';

/** Where this converter runs. Read from its surroundings once, in main.ts. */
export interface Settings {
  /** Where the bucket answers. */
  bucket: string;
  /** The folder films are written in, on their way to the bucket. */
  dir: string;
  /** With this many bytes of a film waiting to go, ffmpeg waits too. */
  disk: number;
  /** How large the objects of a film are, in bytes. */
  chunk: number;
}

/** Who wants to know how a task gets on, and may stop it. */
export interface Watcher {
  signal: AbortSignal;
  /** Something came of the work just now. */
  moved(): void;
  /** What's made so far is this many seconds long, of `of` when that's known. */
  at(seconds: number, of: number | null): void;
}

/** A task being done. Its folder and everything it reads from are gone when it is. */
export interface Work extends Watcher {
  settings: Settings;
  dir: string;
  bucket: Bucket;
  reader: Reader;
}
