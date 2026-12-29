import type { Chapter, Look } from './converter-contract.ts';
import type { FailureCode } from './failure.ts';
import type { File } from './file.ts';
import type { Half, JobNote, JobState, Step } from './job.ts';
import type { ZipFilm } from './zip.ts';

export interface Captions {
  key: string;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  forced: boolean;
}

/** What's known about a film once some of it is here. A field left out stays as it was. */
export interface FilmFacts {
  /** `part`: it can be watched up to `seconds`, and `half` says how to go on. */
  state: 'ready' | 'part' | 'failed';
  file: File;
  type: string;
  /** Another one whenever the bytes are. */
  version: string;
  /** Byte for byte what its own link sends. */
  asIs: boolean;
  seconds: number | null;
  height: number | null;
  audio: Look['audio'];
  chapters: Chapter[];
  captions: Captions[];
  poster: string | null;
  print: string | null;
  half: Half | null;
  /** Why it's there only as it came, when it couldn't be made into what every device plays. */
  note: FailureCode | null;
}

/**
 * What everyone sees of films and jobs: the database, and whoever is told when
 * something changes. A job never asks it about its own state.
 */
export interface Book {
  /** Takes one of the places for work of this kind, unless they're all taken. The same job may ask twice. */
  admit(job: JobNote): Promise<boolean>;
  note(job: JobNote): Promise<void>;
  /**
   * The job is over, so its place is free: the next in line is nudged, and so is the
   * zip it was part of. A zip that was called off takes its films' jobs with it.
   */
  ended(job: JobNote): Promise<void>;
  /** Makes sure the film may take so many bytes in all, clearing old films if it has to. False when that's too much. */
  room(film: string, bytes: number): Promise<boolean>;
  /** Counts processor time of the converter against the month's. False when that's used up: nothing goes on then. */
  spend(job: string, seconds: number): Promise<boolean>;
  /** Whether a picture may be made again, which takes hours. No longer when what's left is for films that need minutes. */
  mayEncode(): Promise<boolean>;
  /** Another film that's the same file, here or on its way. */
  twin(film: string, print: string): Promise<string | null>;
  /** `film` turned out to be `twin`: every link to it means that one now, and it's gone. */
  merge(film: string, twin: string, options: { convert: boolean }): Promise<void>;
  /**
   * Writes down what's known of a film. Files it had and no longer has are
   * deleted a little later, for whoever is watching. False when the film was deleted.
   */
  film(id: string, facts: Partial<FilmFacts>): Promise<boolean>;
  /** The files a film is made of now, half ones too: objects, and what rows of objects start with. */
  uses(film: string): Promise<string[]>;
  /** Starts copying one film out of a zip. Asked twice, it says the same. Nothing when the film is here already. */
  unpack(
    zip: { film: string; who: string; job: string; url: string },
    film: ZipFilm,
  ): Promise<{ film: string; job: string } | null>;
  jobs(ids: string[]): Promise<Map<string, { state: JobState; step: Step }>>;
}
