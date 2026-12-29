import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { CHUNK } from '@sang/film-jobs/converter';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { words } from '../src/run.ts';
import { type Lab, lab, picture } from './kit.ts';
import { complaints } from './seen.ts';

const MB = 1024 * 1024;
const WAITING = 32 * MB;
/** An object comes in this often: 320 MB a second. Without a network, ffmpeg writes all of a film before it's first looked at. */
const NETWORK_MS = 25;

let on: Lab;
beforeAll(async () => {
  on = await lab({ chunk: CHUNK, disk: WAITING });
});
afterAll(() => on.stop());

/** What the films being made take on the disk. */
async function taken(): Promise<number> {
  const { dir } = on.settings;
  const files = await fs.readdir(dir, { recursive: true });
  const sizes = await Promise.all(files.map((f) => fs.stat(path.join(dir, f)).catch(() => null)));
  return sizes.reduce((sum, s) => sum + (s?.isFile() ? s.blocks * 512 : 0), 0);
}

/** Until the film being made grows no more. */
async function standsStill(): Promise<void> {
  let was = -1;
  const isStill = async () => {
    const [before, now] = [was, await taken()];
    was = now;
    return before === now;
  };
  await vi.waitUntil(isStill, { interval: 300, timeout: 20_000 });
}

it('makes a film much larger than the disk it gets, also when the bucket is slow', async () => {
  const film = await on.film('large.mkv', [
    ...picture('1280x720'),
    ...words('-t 14 -c:v libx264 -preset ultrafast -qp 0 -g 24 -pix_fmt yuv420p'),
  ]);
  let most = 0;
  let slow: Promise<void> | undefined;
  let network = Promise.resolve();
  on.bucket.before = async (asked) => {
    if (asked.startsWith('GET')) {
      network = network.then(() => wait(NETWORK_MS));
      return network;
    }
    if (!asked.startsWith('PUT')) return;
    // The first few aren't answered for so long that ffmpeg could write all of the film meanwhile.
    slow ??= standsStill();
    await slow;
    most = Math.max(most, await taken());
  };
  const made = await on.make({ do: 'film', in: film, out: 'films/large', captions: [], partial: false });
  expect(made.file?.size).toBeGreaterThan(350 * MB);
  // What waits to go, what's on its way, and the end, where the index will be.
  expect(most).toBeLessThan(WAITING + 5 * CHUNK + 96 * MB + 32 * MB);
  expect(await complaints(await on.save(made.file, 'large.mp4'))).toBe('');
  expect(await on.left()).toEqual([]);
});
