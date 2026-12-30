// What a job asks of the converter (apps/converter), and what comes back.
//
// The converter has no internet and knows no address but the bucket's: it reads
// and writes objects by their key at BUCKET_HOST, which the job's Durable Object
// answers for that job's own keys only. A large object it reads in parts, with a Range.
//
//   PUT  /tasks/<id>   { do: …, … }  starts it. The same id again changes nothing.
//   GET  /tasks/<id>                 how far it is, or 404 when this container never heard of it
//                                    (it's a new one, so the task has to be started again)
//   DELETE /tasks/<id>               stops it
//
// It does one task at a time: a new one ends the one before it. One that gets nowhere for ten minutes, or isn't done
// after four hours, ends as failed.

import type { File } from './file.ts';

export { CHUNK, countOf, evenly, type File, keyOf, slices } from './file.ts';

export const BUCKET_HOST = 'films.sang.internal';

/** A file to read. One that stopped partway has a gap: what came, and perhaps its end. */
export interface Input {
  size: number;
  spans: (File & { /** Where in the whole it goes. */ at: number })[];
}

/** A file to write goes in at `<base>/00001` and on as it grows, and `<base>/00000` last. */
export type Output = string;

/** How small, and for whom. */
export interface Goal {
  /** The picture is made no higher than this. */
  height?: 480 | 720 | 1080;
  /** H.264, which every device plays, instead of AV1, which is half the size. */
  everywhere: boolean;
  /** The most the film may take, in bytes. */
  most: number;
}

export interface Track {
  /** Which one it is among the file's tracks of its kind, from 0. */
  n: number;
  codec: string;
  language: string | null;
  title: string | null;
  isDefault: boolean;
}
export interface AudioTrack extends Track {
  channels: number;
}
export interface CaptionTrack extends Track {
  forced: boolean;
  /** Pictures of text (from discs) can't be made into captions. */
  isText: boolean;
}
export interface Chapter {
  at: number;
  title: string;
}

/** What's in a file. */
export interface Look {
  seconds: number;
  container: string;
  picture: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    hdr: boolean;
    profile5: boolean;
    bitrate: number;
  } | null;
  audio: AudioTrack[];
  captions: CaptionTrack[];
  chapters: Chapter[];
}

/** Where a film is cut to be made smaller: `from` is between two frames, `first` is the time of the frame after it. */
export interface Cut {
  from: number;
  first: number;
}

export type Task =
  /** What's in it. */
  | { do: 'look'; in: Input }
  /** An MP4 with the picture as it is and every audio track, and each caption track as a file of its own. */
  | { do: 'film'; in: Input; out: Output; captions: { n: number; key: string }[]; partial: boolean }
  /** From a stream's files: the picture (with or without sound) and any sound that came apart. */
  | {
      do: 'stream';
      picture: Input[];
      sound: { files: Input[]; language: string | null; title: string | null }[];
      out: Output;
    }
  /** Only the captions of a film that needs nothing else. */
  | { do: 'captions'; in: Input; captions: { n: number; key: string }[] }
  /** One picture of it, as a JPEG. */
  | { do: 'poster'; in: Input; key: string; at: number }
  /** Where to cut it. */
  | { do: 'cuts'; in: Input; every: number }
  /** One piece of the picture, made again. `rate` is in kbit/s: the most it may take, or what it should take without a `height`. */
  | { do: 'piece'; in: Input; out: Output; from: number; to: number | null; goal: Goal; rate: number }
  /** All the sound, made again. */
  | { do: 'sound'; in: Input; out: Output; tracks: { n: number; rate: number; channels: number }[] }
  /** The pieces and the sound in one film. */
  | { do: 'join'; pieces: { in: Input; seconds: number | null }[]; startsAt: number; sound: Input | null; out: Output };

export interface Made {
  /** What was written at the task's `out`. */
  file?: File;
  seconds?: number;
  look?: Look;
  /** How high the picture came out. */
  height?: number;
  cuts?: Cut[];
  /** The time of the picture's first frame, measured from the film's start. */
  startsAt?: number;
  /** Caption files that were made: an empty track makes none. */
  captions?: { n: number; key: string }[];
  /** The poster, when there was a picture to take. */
  poster?: string;
}

export type TaskStatus =
  /** `moved` grows as long as it gets anywhere. */
  | { state: 'running'; pct: number; moved: number }
  | { state: 'done'; made: Made }
  /** `code`: trying again won't help. */
  | {
      state: 'failed';
      error: string;
      code?: 'no_picture' | 'picture_unplayable' | 'no_length' | 'colours_unknown' | 'stream_holes';
    };

/** Pictures every browser Sang is for plays in an MP4, given the hardware. */
export const PLAYS_PICTURE = new Set(['h264', 'hevc', 'av1', 'vp9']);
/** And in a WebM. VP8 fits in nothing else, so it can't be made into an MP4 as it is. */
const PLAYS_IN_WEBM = new Set(['vp8', 'vp9', 'av1']);
const PLAYS_SOUND = new Set(['aac', 'mp3', 'opus', 'flac']);

/** Whether a browser plays this as it is, going by what's in it. */
export function playsAsIs({ picture, container, audio }: Look): boolean {
  if (!picture) return false;
  const webm = container.includes('webm');
  if (!webm && !container.includes('mp4')) return false;
  if (!(webm ? PLAYS_IN_WEBM : PLAYS_PICTURE).has(picture.codec)) return false;
  return audio.every((a) => PLAYS_SOUND.has(a.codec) || (webm && a.codec === 'vorbis'));
}

/** How the sound is made again for a smaller film, and what's left for the picture, in kbit/s. */
export function budget(
  goal: Goal,
  seconds: number,
  audio: AudioTrack[],
): { sound: { n: number; rate: number; channels: number }[]; picture: number } {
  const all = (goal.most * 8 * 0.94) / seconds / 1000; // some is left for the container
  const small = goal.height !== undefined;
  let sound = audio.map((a) => {
    const channels = Math.max(1, a.channels || 2);
    if (small) return { n: a.n, rate: channels === 1 ? 64 : 96, channels: Math.min(2, channels) };
    return channels > 2 ? { n: a.n, rate: 224, channels: 6 } : { n: a.n, rate: channels === 1 ? 64 : 128, channels };
  });
  const sum = () => sound.reduce((n, a) => n + a.rate, 0);
  if (sum() > all * 0.25)
    sound = sound.map((a) => ({ n: a.n, rate: Math.min(96, a.rate), channels: Math.min(2, a.channels) }));
  return { sound, picture: Math.floor(Math.min(8000, all - sum())) };
}
