// The Dockerfile names each file that goes into the image. Whoever makes the converter need another one finds out here,
// and not when it's live.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { container } from './container.ts';

const TOP = path.join(import.meta.dirname, '../../..');
let image: string;

beforeAll(async () => {
  image = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'converter-image-')));
});
afterAll(() => fs.rm(image, { recursive: true }));

it('has all it needs to start', async () => {
  const lines = (await fs.readFile(path.join(TOP, 'apps/converter/Dockerfile'), 'utf8')).split('\n');
  for (const line of lines) {
    const [, files, to] = /^COPY (.+) (\S+)$/.exec(line) ?? [];
    for (const file of files?.split(' ') ?? [])
      await fs.cp(path.join(TOP, file), path.join(image, to ?? '', to?.endsWith('/') ? path.basename(file) : ''), {
        recursive: true,
      });
    if (line.startsWith('RUN mkdir')) execFileSync('sh', ['-c', line.slice('RUN '.length)], { cwd: image });
  }
  const box = container({ bucket: 'http://127.0.0.1:1', dir: image, disk: 0, chunk: 0 }, image);
  try {
    await box.up('small');
    expect((await box.ask('/health')).status).toBe(200);
  } finally {
    await box.down();
  }
});
