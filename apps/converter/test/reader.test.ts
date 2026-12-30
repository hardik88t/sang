import type { Input } from '@sang/film-jobs/converter';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bytesOf } from '../../../packages/film-jobs/test/kit.ts';
import { Bucket } from '../src/bucket.ts';
import { Reader } from '../src/reader.ts';
import { type TestBucket, testBucket } from './kit.ts';

const MB = 1024 * 1024;
const SIZE = 19 * MB + 7;
const NAME = 'films/a/film-2.mp4';
const film = bytesOf(SIZE);
const input: Input = { size: SIZE, spans: [{ base: NAME, size: SIZE, head: SIZE, chunk: SIZE, one: true, at: 0 }] };

let bucket: TestBucket;
let reader: Reader;
beforeEach(async () => {
  bucket = await testBucket();
  bucket.memory.files.set(NAME, film);
  reader = new Reader(new Bucket(bucket.url, new AbortController().signal, () => {}));
  await reader.start();
});
afterEach(() => {
  reader.stop();
  bucket.stop();
});

const read = async (range?: string) => {
  const res = await fetch(reader.open(input), range ? { headers: { range } } : {});
  return Buffer.from(await res.arrayBuffer());
};

it('reads a film that is one object in parts, and never all of it at once', async () => {
  expect((await read()).equals(film)).toBe(true);
  expect(bucket.ranges).toEqual([
    `bytes=0-${8 * MB - 1}`,
    `bytes=${8 * MB}-${16 * MB - 1}`,
    `bytes=${16 * MB}-${SIZE - 1}`,
  ]);
});

it('reads a stretch across two parts, and the end', async () => {
  const from = 8 * MB - 3;
  expect((await read(`bytes=${from}-${from + 9}`)).equals(film.subarray(from, from + 10))).toBe(true);
  expect((await read(`bytes=${SIZE - 5}-`)).equals(film.subarray(SIZE - 5))).toBe(true);
});

it('tries again when all of it comes instead of a part', async () => {
  bucket.whole = 1;
  expect((await read('bytes=100-199')).equals(film.subarray(100, 200))).toBe(true);
});
