import type { Input, Task } from '@sang/film-jobs/converter';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { words } from '../src/run.ts';
import { type Container, container } from './container.ts';
import { shrink } from './job.ts';
import { type Lab, lab, picture, X264 } from './kit.ts';
import { about, beeps, complaints, flashes, frames } from './seen.ts';

const SECONDS = 15;
const EVERY = 2;

let on: Lab;
let box: Container;
let film: Input;

beforeAll(async () => {
  on = await lab();
  // Every two seconds it's white for a moment, and beeps. A second track has a tone all along.
  const now = `lt(mod(t,${EVERY}),0.1)`;
  const beep = `aevalsrc='if(${now},0.6*sin(2*PI*1000*t),0)':s=48000`;
  film = await on.film('film.mkv', [
    ...[...picture('426x240'), '-f', 'lavfi', '-i', beep, ...words('-f lavfi -i sine=440:r=48000')],
    ...words(`-map 0 -map 1 -map 2 -t ${SECONDS}`),
    ...['-vf', `drawbox=c=white:t=fill:enable='${now}'`],
    ...[...X264, ...words('-c:a aac -metadata:s:a:0 language=eng')],
  ]);
});
afterAll(() => on.stop());
beforeEach(() => {
  box = container(on.settings);
});
afterEach(() => box.down());

const small = { height: 480, everywhere: false, most: 8e9 } as const;
const asked = () => box.asked.map((task) => (task.do === 'piece' ? `piece at ${Math.round(task.from)}` : task.do));
const moments = Array.from({ length: Math.ceil(SECONDS / EVERY) }, (_, i) => i * EVERY);
const isPiece = (task: Task, n: number) =>
  task.do === 'piece' && box.asked.filter((t) => t.do === 'piece').length === n;

/** The same frames at the same moments, with the sound that goes with them. */
async function expectWhole(file: string) {
  const [said, had, has, seen, heard, stops] = await Promise.all([
    complaints(file),
    frames(on.at('film.mkv')),
    frames(file),
    flashes(file),
    beeps(file),
    beeps(file, 1, 0.01),
  ]);
  expect(said).toBe('');
  expect(has.length).toBe(SECONDS * 24);
  expect(Math.max(...has.map((time, i) => Math.abs(time - (had[i] ?? 0))))).toBeLessThan(0.002);
  expect(seen.length).toBe(moments.length);
  // The first beep is at the very start, with no silence before it.
  for (const [i, at] of moments.slice(1).entries()) {
    expect(Math.abs((seen[i + 1] ?? 0) - at)).toBeLessThan(0.002);
    expect(Math.abs((heard[i] ?? 0) - at)).toBeLessThan(0.05);
  }
  // The tone never stops, not even for the length of one AAC frame, until the film does.
  expect(stops.filter((time) => time < SECONDS)).toEqual([]);
}

describe('a film made smaller', () => {
  it('has every frame where it was, sound without gaps, and both together to the end', async () => {
    const { note, facts } = await shrink(on, box, film, small).over;
    expect(note).toMatchObject({ state: 'done', why: null });
    expect(asked()).toEqual(['look', 'cuts', 'piece at 0', 'piece at 4', 'piece at 8', 'sound', 'join', 'poster']);
    const file = await on.save(facts.file, 'small.mp4');
    expect((await about(file)).streams.map((s) => [s.codec_name, s.height, s.channels, s.tags?.language])).toEqual([
      ['av1', 240, undefined, 'und'],
      ['aac', undefined, 1, 'eng'],
      ['aac', undefined, 1, 'und'],
    ]);
    expect(facts.file?.size).toBeLessThan(film.size);
    await expectWhole(file);
  });

  it('loses one piece when the container dies in the middle', async () => {
    let died: Promise<void> | null = null;
    box.onRunning = (task, moved) => {
      if (!died && isPiece(task, 2) && moved > 0) died = box.die();
    };
    const { note, facts } = await shrink(on, box, film, { ...small, everywhere: true }).over;
    expect(note.state).toBe('done');
    expect(box.starts).toBe(2);
    expect(asked().filter((name) => name.startsWith('piece'))).toEqual([
      ...['piece at 0', 'piece at 4', 'piece at 4', 'piece at 8'],
    ]);
    await expectWhole(await on.save(facts.file, 'again.mp4'));
  });

  it('fits in the size that was asked for', async () => {
    const most = 1_500_000;
    const { note, facts } = await shrink(on, box, film, { everywhere: true, most }).over;
    expect(note.state).toBe('done');
    expect(facts.file?.size).toBeLessThan(most);
    expect(facts.file?.size).toBeGreaterThan(most * 0.6);
    expect((await about(await on.save(facts.file, 'fits.mp4'))).streams[0]?.codec_name).toBe('h264');
  });

  it('is called off at once, and nothing of it is left', async () => {
    const { runner, over } = shrink(on, box, film, small);
    const cancelled = new Promise<boolean>((resolve) => {
      box.onRunning = (task) => {
        if (isPiece(task, 1)) resolve(runner.cancel());
      };
    });
    expect(await cancelled).toBe(true);
    expect((await over).note.state).toBe('cancelled');
    expect([...on.bucket.memory.files.keys()].filter((key) => key.startsWith('work/'))).toEqual([]);
  });
});
