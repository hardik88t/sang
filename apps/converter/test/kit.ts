// A folder of made-up films and a bucket to read them from.
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { evenly, type File, type Input, keyOf, type Made, type Task } from '@sang/film-jobs/converter';
import { type MemoryBucket, memoryBucket } from '../../../packages/film-jobs/test/kit.ts';
import { words } from '../src/run.ts';
import { doTask } from '../src/task.ts';
import type { Settings, Watcher } from '../src/work.ts';

const exec = promisify(execFile);
export const sh = (command: string, args: string[]) => exec(command, args, { maxBuffer: 1 << 28 });

/** A moving picture with noise in it, so that it takes some space. */
export const picture = (size = '640x360', noise = 20) =>
  words(`-f lavfi -i testsrc2=s=${size}:r=24,noise=alls=${noise}:allf=t`);
export const TONE = words('-f lavfi -i sine=440:r=48000');
/** Quick to make, and it can start every two seconds. */
export const X264 = words('-c:v libx264 -preset ultrafast -g 48 -keyint_min 48 -sc_threshold 0 -pix_fmt yuv420p');

/** Every two seconds from `start` on, for a moment: then the picture is white, and there's a beep. */
export const EVERY = 2;
const now = (start = 0) => `gte(t,${start})*lt(mod(t-${start},${EVERY}),0.1)`;
export const FLASHES = ['-vf', `drawbox=c=white:t=fill:enable='${now()}'`];
export const beep = (start = 0) => `aevalsrc='if(${now(start)},0.6*sin(2*PI*1000*t),0)':s=48000`;

export interface TestBucket {
  url: string;
  memory: MemoryBucket;
  /** The next this many requests are answered with an error. */
  failing: number;
  /** The parts of objects that were asked for. */
  ranges: string[];
  /** The next this many are answered with all of an object, though a part was asked. */
  whole: number;
  /** Hears of a request (`GET films/a/00000`) before it's answered, and may keep it waiting. */
  before: (asked: string) => Promise<void> | void;
  stop(): void;
}

export async function testBucket(): Promise<TestBucket> {
  const memory = memoryBucket();
  const server = http.createServer(async (req, res) => {
    const key = decodeURIComponent((req.url ?? '').slice(1));
    const parts: Buffer[] = [];
    for await (const part of req as AsyncIterable<Buffer>) parts.push(part);
    await bucket.before(`${req.method} ${key}`);
    if (bucket.failing > 0) {
      bucket.failing--;
      res.writeHead(503).end();
      return;
    }
    if (req.method === 'PUT') memory.files.set(key, Buffer.concat(parts));
    if (req.method === 'DELETE') memory.files.delete(key);
    const found = memory.files.get(key);
    if (req.method === 'GET' && !found) res.writeHead(404).end();
    else if (req.method === 'GET' && req.headers.range) {
      bucket.ranges.push(req.headers.range);
      const [from = 0, to = 0] = req.headers.range.slice('bytes='.length).split('-').map(Number);
      if (bucket.whole-- > 0) res.end(found);
      else res.writeHead(206).end(found?.subarray(from, to + 1));
    } else res.end(req.method === 'GET' ? found : undefined);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const bucket: TestBucket = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    memory,
    failing: 0,
    ranges: [],
    whole: 0,
    before: () => {},
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
  return bucket;
}

export interface Lab {
  bucket: TestBucket;
  settings: Settings;
  /** A file in this lab's folder. */
  at(name: string): string;
  /** Makes a film with ffmpeg and puts it in the bucket, at `films/<name>`. */
  film(name: string, args: string[]): Promise<Input>;
  put(name: string): Promise<Input>;
  /** Out of the bucket and onto the disk, to be looked at. */
  save(file: File | undefined, name: string): Promise<string>;
  /** Does one task, start to end. */
  make(task: Task, watcher?: Partial<Watcher>): Promise<Made>;
  /** What tasks left behind on the disk. */
  left(): Promise<string[]>;
  stop(): Promise<void>;
}

/** Objects are small in here, so that a short film has many. */
export async function lab(more: Partial<Settings> = {}): Promise<Lab> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'converter-test-'));
  const work = path.join(dir, 'work');
  await fs.mkdir(work);
  const bucket = await testBucket();
  const settings = { bucket: bucket.url, dir: work, disk: 1 << 30, chunk: 256 * 1024, ...more };
  const me: Lab = {
    bucket,
    settings,
    at: (name) => path.join(dir, name),
    async film(name, args) {
      await sh('ffmpeg', [...words('-nostdin -v error -y'), ...args, me.at(name)]);
      return me.put(name);
    },
    async put(name) {
      const bytes = await fs.readFile(me.at(name));
      const { chunk } = settings;
      const base = `films/${name}`;
      for (let n = 0; n * chunk < bytes.length; n++)
        bucket.memory.files.set(keyOf(base, n), bytes.subarray(n * chunk, (n + 1) * chunk));
      return { size: bytes.length, spans: [{ ...evenly(base, bytes.length, chunk), at: 0 }] };
    },
    async save(file, name) {
      if (!file) throw new Error('Nothing was made');
      await fs.writeFile(me.at(name), bucket.memory.whole(file));
      return me.at(name);
    },
    make: (task, watcher = {}) =>
      doTask(task, settings, { signal: new AbortController().signal, moved: () => {}, at: () => {}, ...watcher }),
    left: () => fs.readdir(work),
    async stop() {
      bucket.stop();
      await fs.rm(dir, { recursive: true });
    },
  };
  return me;
}
