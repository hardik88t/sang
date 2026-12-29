// Films that don't keep time as an MP4 does. In recordings from TV the clock can start anywhere, and picture and sound
// don't start together. Old ones don't say when a frame is shown.
import type { Input } from '@sang/film-jobs/converter';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { words } from '../src/run.ts';
import { type Container, container } from './container.ts';
import { shrink } from './job.ts';
import { beep, EVERY, FLASHES, type Lab, lab, picture, X264 } from './kit.ts';
import { beeps, flashes, frames } from './seen.ts';

let on: Lab;
let box: Container;

beforeAll(async () => {
  on = await lab();
});
afterAll(() => on.stop());
beforeEach(() => {
  box = container(on.settings);
});
afterEach(() => box.down());

/** Made smaller, it has every frame, each when it was, and flashes when it beeps. */
async function expectInTime(film: Input, count: number) {
  const { note, facts } = await shrink(on, box, film, { height: 480, everywhere: true, most: 8e9 }).over;
  expect(note.state).toBe('done');
  expect(box.asked.filter((task) => task.do === 'piece').length).toBeGreaterThan(1);
  const file = await on.save(facts.file, 'small.mp4');
  const [has, seen, heard] = [await frames(file), await flashes(file), await beeps(file)];
  expect(has.length).toBe(count);
  expect(Math.max(...has.map((time, i) => Math.abs(time - (has[0] ?? 0) - i / 24)))).toBeLessThan(0.002);
  expect(heard.length).toBeGreaterThanOrEqual(4);
  for (const at of heard.slice(0, 4)) expect(Math.min(...seen.map((time) => Math.abs(time - at)))).toBeLessThan(0.05);
}

it.each([
  ['picture', 0.5, 0],
  ['sound', 0, 0.5],
])('a recording whose %s starts later', async (what, picturesAt, soundAt) => {
  const film = await on.film(`${what}.ts`, [
    ...['-itsoffset', String(picturesAt), ...picture('426x240')],
    ...['-itsoffset', String(soundAt), '-f', 'lavfi', '-i', beep(EVERY - soundAt), '-t', '10'],
    ...[...FLASHES, ...X264, ...words('-c:a aac -output_ts_offset 100 -f mpegts')],
  ]);
  await expectInTime(film, (10 - picturesAt) * 24);
});

it('an old film', async () => {
  const film = await on.film('old.avi', [
    ...[...picture('426x240'), '-f', 'lavfi', '-i', beep(EVERY), '-t', '10', ...FLASHES],
    ...words('-c:v mpeg4 -vtag DIVX -q:v 5 -bf 2 -g 48 -c:a libmp3lame'),
  ]);
  await expectInTime(film, 10 * 24);
});
