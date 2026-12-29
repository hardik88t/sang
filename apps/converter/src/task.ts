// One task, from what's asked to what's made.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Made, Task } from '@sang/film-jobs/converter';
import { Bucket } from './bucket.ts';
import { captions } from './captions.ts';
import { film, stream } from './film.ts';
import { probe } from './look.ts';
import { poster } from './poster.ts';
import { Reader } from './reader.ts';
import { cuts, join, piece, sound } from './smaller.ts';
import type { Settings, Watcher, Work } from './work.ts';

export type Do<K extends Task['do']> = Extract<Task, { do: K }>;

/** Does it. Whichever way it ends, by then nothing of it runs any more, and nothing is left on the disk. */
export async function doTask(task: Task, settings: Settings, watcher: Watcher): Promise<Made> {
  const bucket = new Bucket(settings.bucket, watcher.signal, watcher.moved);
  const reader = new Reader(bucket);
  const dir = await fs.mkdtemp(path.join(settings.dir, 'film-'));
  try {
    await reader.start();
    return await carryOut(task, { ...watcher, settings, dir, bucket, reader });
  } finally {
    reader.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function carryOut(task: Task, work: Work): Promise<Made> {
  switch (task.do) {
    case 'look':
      return { look: (await probe(work.reader.open(task.in), work.signal)).look };
    case 'film':
      return film(work, task);
    case 'stream':
      return stream(work, task);
    case 'captions':
      return captions(work, task);
    case 'poster':
      return poster(work, task);
    case 'cuts':
      return cuts(work, task);
    case 'piece':
      return piece(work, task);
    case 'sound':
      return sound(work, task);
    case 'join':
      return join(work, task);
  }
}
