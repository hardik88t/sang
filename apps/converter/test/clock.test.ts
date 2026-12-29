// Recordings from TV: their clock can start anywhere, and their picture and sound don't start together.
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

it.each([
  ['picture', 0.5, 0],
  ['sound', 0, 0.5],
])('keeps time when its %s starts later', async (what, picturesAt, soundAt) => {
  const name = `${what}.ts`;
  const tv = await on.film(name, [
    ...['-itsoffset', String(picturesAt), ...picture('426x240')],
    ...['-itsoffset', String(soundAt), '-f', 'lavfi', '-i', beep(EVERY - soundAt), '-t', '10'],
    ...[...FLASHES, ...X264, ...words('-c:a aac -output_ts_offset 100 -f mpegts')],
  ]);
  const { note, facts } = await shrink(on, box, tv, { height: 480, everywhere: true, most: 8e9 }).over;
  expect(note.state).toBe('done');
  const file = await on.save(facts.file, `${what}.mp4`);
  const [had, has] = [await frames(on.at(name)), await frames(file)];
  const since = (times: number[]) => times.map((time) => time - (times[0] ?? 0));
  expect(has.length).toBe(had.length);
  expect(Math.max(...since(has).map((time, i) => Math.abs(time - (since(had)[i] ?? 0))))).toBeLessThan(0.002);
  const [seen, heard] = [await flashes(file), await beeps(file)];
  expect(heard.length).toBeGreaterThanOrEqual(4);
  for (const at of heard.slice(0, 4)) expect(Math.min(...seen.map((time) => Math.abs(time - at)))).toBeLessThan(0.05);
});
