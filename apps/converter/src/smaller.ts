// Making a film's picture and sound again, a piece at a time, and joining the
// pieces without anyone seeing where.
//
// Two things make that work. A piece ends between two frames, not at one: then no
// frame is in two pieces or in none, whatever its time is rounded to. And the
// pieces are laid end to end by the times their first frames had in the film, not
// by how long the pieces say they are, so nothing drifts away from the sound.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Cut, Goal, Made } from '@sang/film-jobs/converter';
import { pictureOf, probe, type Seen } from './look.ts';
import { toPlainColours } from './poster.ts';
import { FROM_HERE, FROM_LIST, ffmpeg, Hopeless, run, words } from './run.ts';
import type { Do } from './task.ts';
import type { Work } from './work.ts';
import { write } from './writer.ts';

/**
 * What goes before `-i`, so that ffmpeg counts from `at` seconds into the film, whatever is taken from it.
 *
 * Without `-copyts` it would count from the first thing it uses. A recording from TV often starts with one of the two:
 * the sound, made on its own, and the picture would then each start at 0, and no longer go together. It starts reading
 * where it can, a little before `at`. What's too much is for `trim` to leave out, which goes by the same count.
 */
const countFrom = ({ start }: Seen, at = 0): string[] => [
  '-copyts',
  ...(at > 0 ? ['-noaccurate_seek', '-seek_timestamp', '1', '-ss', (start + at).toFixed(6)] : []),
  '-itsoffset',
  (-start - at).toFixed(6),
];

// ---------- Where to cut ----------

interface Frame {
  time: number;
  /** The film can start here. */
  key: boolean;
}

/** The frames in the `long` seconds from `at` on, and a few before. Times are the file's own. */
async function framesAt(work: Work, source: string, index: number, at: number, long: number): Promise<Frame[]> {
  const list = async (what: string) => {
    const where = ['-select_streams', String(index), '-read_intervals', `${at.toFixed(3)}%+${long}`];
    const args = [...words('-v error -of csv=p=0'), ...FROM_HERE, ...where, '-show_entries', what, source];
    const said = await run('ffprobe', args, work.signal);
    work.moved();
    return said
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(','));
  };
  const packets = (await list('packet=pts_time,flags')).map(([time, flags]) => ({
    time: Number(time),
    key: Boolean(flags?.includes('K')),
  }));
  if (packets.length && packets.every((p) => Number.isFinite(p.time))) return packets;
  // Old films don't say when a frame is shown until it's unpacked.
  const frames = (await list('frame=key_frame,best_effort_timestamp_time')).map(([key, time]) => ({
    time: Number(time),
    key: key === '1',
  }));
  return frames.filter((f) => Number.isFinite(f.time));
}

export async function cuts(work: Work, task: Do<'cuts'>): Promise<Made> {
  const source = work.reader.open(task.in);
  const seen = await probe(source, work.signal);
  const { index } = pictureOf(seen);
  const { start, look } = seen;
  const first = Math.min(...(await framesAt(work, source, index, start, 2)).map((f) => f.time));
  const found: Cut[] = [];
  for (let at = task.every; at < look.seconds - task.every / 2; at += task.every) {
    const cut = await cutAfter(work, source, index, start + at);
    work.at(at, look.seconds);
    if (!cut) continue;
    const from = cut.from - start;
    if (from > (found.at(-1)?.from ?? 0) + task.every / 3 && from < look.seconds - 5)
      found.push({ from, first: cut.first - start });
  }
  return { cuts: found, startsAt: Number.isFinite(first) ? Math.max(0, first - start) : 0 };
}

/** The first place to cut from `at` on, by the file's own clock. Some films can start only every half a minute. */
async function cutAfter(work: Work, source: string, index: number, at: number): Promise<Cut | null> {
  for (const long of [12, 45]) {
    // From a second before: the film may well start again exactly at `at`, and the cut goes before that.
    const frames = await framesAt(work, source, index, at - 1, long);
    const first = Math.min(...frames.filter((f) => f.key && f.time >= at).map((f) => f.time));
    if (!Number.isFinite(first)) continue;
    const before = Math.max(...frames.filter((f) => f.time < first - 0.0005).map((f) => f.time));
    // A hole in the picture is no place to cut: which side its frames are on can't be told for sure.
    return first - before < 1 ? { from: (before + first) / 2, first } : null;
  }
  return null;
}

// ---------- A piece of the picture ----------

const EVERYWHERE = words('-c:v libx264 -preset faster -profile:v high');
// AV1 looks like H.264 of twice the size. Preset 8 comes out about as small as the slower ones, in a third of the time.
const SMALLEST = words('-c:v libsvtav1 -preset 8');

/** Fits in 1280x720, say, or 720x1280 when it's held upright. Never made bigger. */
function scaleTo(height: number): string {
  const wide = Math.ceil((height * 16) / 18) * 2;
  const [w, h] = [`if(gt(iw,ih),${wide},${height})`, `if(gt(iw,ih),${height},${wide})`];
  return `scale=w='min(iw,${w})':h='min(ih,${h})':force_original_aspect_ratio=decrease:force_divisible_by=2`;
}

function pictureArgs(goal: Goal, rate: number, fps: number, transfer: string | null) {
  const isAv1 = goal.height !== undefined && !goal.everywhere;
  // Without a height only the size counts: H.264 no larger than 1080p, or 720p when there's little room.
  const height = goal.height ?? (rate < 1500 ? 720 : 1080);
  const quality = goal.height === undefined ? ['-b:v', `${rate}k`] : ['-crf', isAv1 ? '35' : '23'];
  const most = ['-maxrate', `${goal.height === undefined ? rate * 2 : rate}k`, '-bufsize', `${rate * 4}k`];
  return {
    filters: [
      scaleTo(height),
      ...(transfer ? toPlainColours(transfer) : []),
      isAv1 ? 'format=yuv420p10le' : 'format=yuv420p',
    ],
    // A player can only start where a picture is whole, so there's one every four seconds.
    args: [...(isAv1 ? SMALLEST : EVERYWHERE), ...quality, ...most, '-g', String(Math.round(fps * 4))],
  };
}

export async function piece(work: Work, task: Do<'piece'>): Promise<Made> {
  const source = work.reader.open(task.in);
  const seen = await probe(source, work.signal);
  const { index, transfer, about } = pictureOf(seen);
  if (about.profile5) throw new Hopeless('colours_unknown');
  const { filters, args } = pictureArgs(task.goal, task.rate, about.fps, transfer);
  const length = task.to === null ? null : task.to - task.from;
  const start = (file: string) =>
    ffmpeg(
      [
        ...words('-fflags +genpts'),
        ...FROM_HERE,
        ...countFrom(seen, task.from),
        '-i',
        source,
        '-map',
        `0:${index}`,
        ...words('-an -sn -dn -map_metadata -1 -map_chapters -1 -vf'),
        [`trim=start=0${length === null ? '' : `:end=${length.toFixed(6)}`}`, ...filters].join(','),
        ...args,
        // Every frame keeps the moment it's shown at, also in films whose frames come unevenly.
        ...words('-fps_mode passthrough -enc_time_base 1:90000 -video_track_timescale 90000 -f mp4'),
        file,
      ],
      work,
      length ?? Math.max(1, seen.look.seconds - task.from),
    );
  return write(work, task.out, start);
}

// ---------- The sound ----------

export async function sound(work: Work, task: Do<'sound'>): Promise<Made> {
  const source = work.reader.open(task.in);
  const seen = await probe(source, work.signal);
  const start = (file: string) =>
    ffmpeg(
      [
        ...words('-fflags +genpts'),
        ...FROM_HERE,
        ...countFrom(seen),
        '-i',
        source,
        ...words('-vn -sn -dn -map_chapters -1'),
        ...task.tracks.flatMap(({ n, rate, channels }, i) => [
          ...['-map', `0:a:${n}`, `-c:a:${i}`, 'aac', `-b:a:${i}`, `${rate}k`, `-ac:a:${i}`, String(channels)],
          // From the film's start on: a track that comes in later has silence first, and one with holes has it there.
          ...[`-filter:a:${i}`, 'aresample=async=1:first_pts=0'],
        ]),
        ...words('-max_muxing_queue_size 4096 -f mp4'),
        file,
      ],
      work,
      seen.look.seconds,
    );
  return write(work, task.out, start);
}

// ---------- All of it together ----------

export async function join(work: Work, task: Do<'join'>): Promise<Made> {
  const list = path.join(work.dir, 'pieces.txt');
  const lines = task.pieces.flatMap((piece) => [
    `file ${work.reader.open(piece.in)}`,
    ...(piece.seconds === null ? [] : [`duration ${piece.seconds.toFixed(6)}`]),
  ]);
  await fs.writeFile(list, ['ffconcat version 1.0', ...lines].join('\n'));
  const withSound = task.sound && work.reader.open(task.sound);
  const start = (file: string) =>
    ffmpeg(
      [
        ...(task.startsAt > 0.001 ? ['-itsoffset', task.startsAt.toFixed(6)] : []),
        ...FROM_LIST,
        '-i',
        list,
        ...(withSound ? [...FROM_HERE, '-i', withSound] : []),
        ...words('-map 0:v:0'),
        ...(withSound ? words('-map 1:a') : []),
        ...words('-c copy -map_chapters -1 -max_muxing_queue_size 4096 -video_track_timescale 90000 -f mp4'),
        file,
      ],
      work,
      task.pieces.reduce((sum, piece) => sum + (piece.seconds ?? 0), 0),
    );
  return write(work, task.out, start);
}
