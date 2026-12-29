// One picture of a film, for lists and pages.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Made } from '@sang/film-jobs/converter';
import { probe, startAt } from './look.ts';
import { FROM_HERE, ffmpeg, words } from './run.ts';
import type { Do } from './task.ts';
import type { Work } from './work.ts';

/** HDR colours, made into the ones every screen shows. */
export const toPlainColours = (transfer: string): string[] => [
  `zscale=tin=${transfer}:pin=bt2020:min=bt2020nc:rin=tv:t=linear:npl=100`,
  'format=gbrpf32le',
  'zscale=p=bt709',
  'tonemap=hable:desat=0',
  'zscale=t=bt709:m=bt709:r=tv',
  'format=yuv420p',
];

export async function poster(work: Work, task: Do<'poster'>): Promise<Made> {
  const source = work.reader.open(task.in);
  const seen = await probe(source, work.signal);
  const { picture } = seen;
  if (!picture) return {};
  const file = path.join(work.dir, 'poster.jpg');
  const at = Math.max(0, Math.min(task.at, seen.look.seconds - 1));
  const filters = [
    // Small first: the next one holds two seconds of pictures, and at full size those take a gigabyte.
    "scale=w='min(iw,960)':h=-2",
    // The most usual looking one, rather than one that happens to be black.
    `thumbnail=${Math.round(picture.about.fps * 2)}`,
    ...(picture.transfer && !picture.about.profile5 ? toPlainColours(picture.transfer) : []),
  ];
  const running = ffmpeg(
    [
      ...FROM_HERE,
      ...startAt(seen, at),
      '-i',
      source,
      '-map',
      `0:${picture.index}`,
      '-vf',
      filters.join(','),
      ...words('-an -sn -frames:v 1 -q:v 4 -pix_fmt yuvj420p -f image2 -update 1'),
      file,
    ],
    work,
  );
  await running.over;
  work.signal.throwIfAborted();
  if (work.reader.failed) throw work.reader.failed;
  const bytes = await fs.readFile(file).catch(() => null);
  if (!bytes?.length) return {};
  await work.bucket.put(task.key, bytes);
  return { poster: task.key };
}
