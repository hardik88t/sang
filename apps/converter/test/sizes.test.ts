import type { Input } from '@sang/film-jobs/converter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { words } from '../src/run.ts';
import { type Lab, lab, picture, X264 } from './kit.ts';
import { about, frames } from './seen.ts';

let on: Lab;
let wide: Input;
let upright: Input;

beforeAll(async () => {
  on = await lab();
  const second = [...words('-t 1'), ...X264];
  wide = await on.film('wide.mkv', [...picture('1920x1080', 2), ...second]);
  upright = await on.film('upright.mkv', [...picture('1080x1920', 2), ...second]);
});
afterAll(() => on.stop());

const heights = [480, 720, 1080] as const;
let count = 0;

async function pieceOf(film: Input, goal: { height?: (typeof heights)[number]; everywhere: boolean }, rate = 4000) {
  const out = `films/piece-${++count}`;
  const task = { do: 'piece', in: film, out, from: 0, to: null, goal: { ...goal, most: 8e9 }, rate } as const;
  const { file, height } = await on.make(task);
  const saved = await on.save(file, `${count}.mp4`);
  const [stream] = (await about(saved)).streams;
  expect(height).toBe(stream?.height);
  expect((await frames(saved)).length).toBe(24);
  return [stream?.codec_name, stream?.pix_fmt, stream?.width, stream?.height];
}
const widths = { 480: 854, 720: 1280, 1080: 1920 };

describe('a picture made again', () => {
  it.each(heights)('at %i lines: AV1, which is the smallest, or H.264 for every device', async (height) => {
    const size = [widths[height], height];
    expect(await pieceOf(wide, { height, everywhere: false })).toEqual(['av1', 'yuv420p10le', ...size]);
    expect(await pieceOf(wide, { height, everywhere: true })).toEqual(['h264', 'yuv420p', ...size]);
  });

  it('is turned as it was, and never made bigger', async () => {
    expect((await pieceOf(upright, { height: 720, everywhere: true })).slice(2)).toEqual([720, 1280]);
    const little = await on.film('little.mkv', [...picture('426x240'), ...words('-t 1'), ...X264]);
    expect((await pieceOf(little, { height: 1080, everywhere: true })).slice(2)).toEqual([426, 240]);
  });

  it('is H.264 when only the size counts, and gets fewer lines when there’s little room', async () => {
    expect(await pieceOf(wide, { everywhere: false }, 4000)).toEqual(['h264', 'yuv420p', 1920, 1080]);
    expect(await pieceOf(wide, { everywhere: false }, 600)).toEqual(['h264', 'yuv420p', 1280, 720]);
  });
});
