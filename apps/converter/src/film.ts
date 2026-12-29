// Films whose picture stays as it is: made into an MP4, or joined from a stream's files.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AudioTrack, Made, Input as Source } from '@sang/film-jobs/converter';
import { captionArgs, sendCaptions } from './captions.ts';
import { fromStart, pictureOf, probe, type Seen } from './look.ts';
import { FROM_HERE, FROM_LIST, ffmpeg, words } from './run.ts';
import type { Do } from './task.ts';
import type { Work } from './work.ts';
import { write } from './writer.ts';

const PLAYS_SOUND = new Set(['aac', 'mp3', 'opus', 'flac']);

/** Sound browsers don't play (Dolby, DTS and such) is made into AAC. The rest stays as it is. */
const soundArgs = (audio: AudioTrack[]) =>
  audio.flatMap(({ codec, channels }, i) => {
    if (PLAYS_SOUND.has(codec)) return [];
    const rate = channels > 2 ? '384k' : '192k';
    return [`-c:a:${i}`, 'aac', `-b:a:${i}`, rate, ...(channels > 6 ? [`-ac:a:${i}`, '6'] : [])];
  });

const asMp4 = (codec: string) => [
  // The name Apple's devices know it by.
  ...(codec === 'hevc' ? ['-tag:v', 'hvc1'] : []),
  ...words('-map_chapters -1 -dn -max_muxing_queue_size 4096 -strict -2 -f mp4'),
];

export async function film(work: Work, task: Do<'film'>): Promise<Made> {
  const source = work.reader.open(task.in);
  const seen = await probe(source, work.signal);
  const { index, about } = pictureOf(seen);
  const { audio, seconds } = seen.look;
  const make = async (captions: { n: number; key: string }[]): Promise<Made> => {
    const start = (file: string) =>
      ffmpeg(
        [
          ...words('-fflags +genpts'),
          ...FROM_HERE,
          ...fromStart(seen),
          '-i',
          source,
          '-map',
          `0:${index}`,
          ...audio.flatMap(({ n }) => ['-map', `0:a:${n}`]),
          '-c',
          'copy',
          ...soundArgs(audio),
          ...asMp4(about.codec),
          file,
          ...captionArgs(work, captions),
        ],
        work,
        seconds,
        about.fps,
      );
    const made = await write(work, task.out, start, task);
    return { ...made, captions: await sendCaptions(work, captions) };
  };
  try {
    return await make(task.captions);
  } catch (err) {
    // Captions that are broken are no reason to go without the film.
    if (!task.captions.length || work.reader.failed || work.signal.aborted) throw err;
    return make([]);
  }
}

/** A stream's files. Its sound may have come apart from the picture, and each may be in several rows, one after another. */
export async function stream(work: Work, task: Do<'stream'>): Promise<Made> {
  const main = await track(work, task.picture, 'picture');
  const { index, about, start: pictureStart } = pictureOf(main.seen);
  const apart: (Input & { audio: AudioTrack; language: string | null; title: string | null })[] = [];
  for (const [i, { files, language, title }] of task.sound.entries()) {
    const it = await track(work, files, `sound-${i}`);
    const [audio] = it.seen.look.audio;
    if (audio) apart.push({ ...it, audio, language, title });
  }
  // A transport stream starts, for ffmpeg, with the first thing that's used of it: its own sound isn't, if there's other.
  if (apart.length && task.picture.length === 1 && main.seen.look.container === 'mpegts') main.start = pictureStart;
  const inputs = [main, ...apart];
  // They share one clock, and ffmpeg starts each of them at 0. What starts later has to stay later.
  const first = Math.min(...inputs.map((i) => i.start));
  const late = ({ start }: Input) => {
    const by = start - first;
    return by > 0.001 && by < 10 ? ['-itsoffset', by.toFixed(6)] : [];
  };
  const audio = apart.length ? apart.map((s) => s.audio) : main.seen.look.audio;
  const run = (file: string) =>
    ffmpeg(
      [
        ...inputs.flatMap((input) => [...words('-fflags +genpts+discardcorrupt'), ...late(input), ...input.args]),
        '-map',
        `0:${index}`,
        ...(apart.length
          ? apart.flatMap((_, i) => ['-map', `${i + 1}:a:0`])
          : audio.flatMap(({ n }) => ['-map', `0:a:${n}`])),
        '-c',
        'copy',
        ...soundArgs(audio),
        ...apart.flatMap(({ language, title }, i) => [
          ...(language ? [`-metadata:s:a:${i}`, `language=${language}`] : []),
          ...(title ? [`-metadata:s:a:${i}`, `title=${title}`] : []),
        ]),
        ...asMp4(about.codec),
        file,
      ],
      work,
      task.picture.length === 1 ? main.seen.look.seconds : null,
    );
  return write(work, task.out, run);
}

interface Input {
  args: string[];
  /** What's in the first of its files. */
  seen: Seen;
  /** What ffmpeg takes for its start, by the clock they share. */
  start: number;
}

/** One of a stream's tracks, as ffmpeg takes it in. */
async function track(work: Work, files: Source[], name: string): Promise<Input> {
  const sources = files.map((file) => work.reader.open(file));
  const [first = ''] = sources;
  const seen = await probe(first, work.signal);
  if (sources.length === 1) return { args: [...FROM_HERE, '-i', first], seen, start: seen.first };
  const list = path.join(work.dir, `${name}.txt`);
  await fs.writeFile(list, ['ffconcat version 1.0', ...sources.map((s) => `file ${s}`)].join('\n'));
  return { args: [...FROM_LIST, '-i', list], seen, start: seen.first };
}
