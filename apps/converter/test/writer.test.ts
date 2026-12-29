import fs from 'node:fs/promises';
import path from 'node:path';
import { scheduler } from 'node:timers/promises';
import { CHUNK } from '@sang/film-jobs/converter';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { words } from '../src/run.ts';
import { type Lab, lab, picture } from './kit.ts';
import { complaints } from './seen.ts';

const MB = 1024 * 1024;
const WAITING = 32 * MB;

let on: Lab;
beforeAll(async () => {
  on = await lab({ chunk: CHUNK, disk: WAITING });
});
afterAll(() => {
  vi.unstubAllEnvs();
  return on.stop();
});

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

/** The disk is busy: the first place that's given back takes until `open` is called. */
async function busyDisk() {
  const [bin, asked, free] = ['bin', 'asked', 'free'].map((name) => on.at(name)) as [string, string, string];
  await fs.mkdir(bin);
  const { PATH } = process.env;
  const script = `#!/bin/sh\ntouch '${asked}'\nuntil [ -e '${free}' ]; do sleep 0.05; done\nPATH='${PATH}' exec fallocate "$@"\n`;
  await fs.writeFile(path.join(bin, 'fallocate'), script, { mode: 0o755 });
  vi.stubEnv('PATH', `${bin}:${PATH}`);
  return {
    isAsked: () =>
      fs.access(asked).then(
        () => true,
        () => false,
      ),
    open: () => fs.writeFile(free, ''),
  };
}

it('makes a film much larger than the disk it gets, also when the bucket and the disk are slow', async () => {
  const film = await on.film('large.mkv', [
    ...picture('1280x720'),
    ...words('-t 14 -c:v libx264 -preset ultrafast -qp 0 -g 24 -pix_fmt yuv420p'),
  ]);
  let most = 0;
  const disk = await busyDisk();
  let slow: Promise<void> | undefined;
  let busy: Promise<void> | undefined;
  let road = Promise.resolve();
  on.bucket.before = async (asked) => {
    if (!asked.startsWith('PUT')) {
      // As from a real bucket, one object after another, at 400 MB a second. From this process's own memory the whole
      // film can be here before ffmpeg has said a word.
      road = road.then(() => scheduler.wait(20));
      await road;
      return;
    }
    // The first few aren't answered for so long that ffmpeg could write all of the film meanwhile.
    slow ??= standsStill();
    await slow;
    if (await disk.isAsked()) busy ??= standsStill().then(disk.open);
    await busy;
    most = Math.max(most, await taken());
  };
  const made = await on.make({ do: 'film', in: film, out: 'films/large', captions: [], partial: false });
  expect(made.file?.size).toBeGreaterThan(350 * MB);
  // What waits to go, what's on its way, and the end, where the index will be.
  expect(most).toBeLessThan(WAITING + 5 * CHUNK + 96 * MB + 32 * MB);
  expect(await complaints(await on.save(made.file, 'large.mp4'))).toBe('');
  expect(await on.left()).toEqual([]);
});
