import type { Timers } from '@sang/kit';
import { Trouble } from './answer.ts';
import type { FilmDisk } from './ports.ts';

/** Counted in steps of this: a phone that slept in between counts one of them, and not all of its sleep. */
const STEP_MS = 2000;
/** The player can have the same bytes from the film's site. */
const READ = 3;
const OTHER = 6;

function within<T>(work: Promise<T>, steps: number, timers: Timers): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let left = steps;
    const tick = () => {
      if (--left) stop = timers.after(STEP_MS, tick);
      else reject(new Trouble('disk'));
    };
    let stop = timers.after(STEP_MS, tick);
    const end = () => stop();
    work.then(resolve, reject).then(end, end);
  });
}

/** A disk that always answers, if only that it's stuck: browsers have had faults that leave a file waiting for good. */
export const patient = (disk: FilmDisk, timers: Timers): FilmDisk => ({
  read: (...given) => within(disk.read(...given), READ, timers),
  write: (...given) => within(disk.write(...given), OTHER, timers),
  finish: (piece) => within(disk.finish(piece), OTHER, timers),
  drop: (piece) => within(disk.drop(piece), OTHER, timers),
  flush: () => within(disk.flush(), OTHER, timers),
  close: () => within(disk.close(), OTHER, timers),
  remove: () => within(disk.remove(), OTHER, timers),
});
