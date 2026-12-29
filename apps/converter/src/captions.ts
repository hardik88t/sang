// Captions, each track a file of its own.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Made } from '@sang/film-jobs/converter';
import { fromStart, probe } from './look.ts';
import { FROM_HERE, ffmpeg } from './run.ts';
import type { Do } from './task.ts';
import type { Work } from './work.ts';

const MOST = 8 * 1024 * 1024; // a file with more than this isn't text

interface Track {
  n: number;
  key: string;
}

const fileOf = (work: Work, { n }: Track) => path.join(work.dir, `${n}.vtt`);

/** For an ffmpeg that reads the film anyway: hours of film are read once for everything. */
export const captionArgs = (work: Work, list: Track[]) =>
  list.flatMap((track) => ['-map', `0:s:${track.n}`, '-c:s', 'webvtt', '-f', 'webvtt', fileOf(work, track)]);

export async function sendCaptions(work: Work, list: Track[]): Promise<Track[]> {
  const sent = [];
  for (const track of list) {
    const text = await fs.readFile(fileOf(work, track)).catch(() => null);
    // A track with no lines in it isn't worth offering.
    if (!text || text.length > MOST || !text.includes('-->')) continue;
    await work.bucket.put(track.key, text);
    sent.push(track);
  }
  return sent;
}

/** Only the captions of a film. */
export async function captions(work: Work, task: Do<'captions'>): Promise<Made> {
  const source = work.reader.open(task.in);
  const seen = await probe(source, work.signal);
  const running = ffmpeg(
    [...FROM_HERE, ...fromStart(seen), '-i', source, ...captionArgs(work, task.captions)],
    work,
    seen.look.seconds,
  );
  const code = await running.over;
  work.signal.throwIfAborted();
  if (work.reader.failed) throw work.reader.failed;
  if (code !== 0) throw new Error(running.why());
  return { captions: await sendCaptions(work, task.captions) };
}
