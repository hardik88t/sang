import { FakeTimers } from '@sang/kit';
import { beforeEach, expect, it } from 'vitest';
import { ApiError } from '../src/app/api.ts';
import { Upload, type Wire } from '../src/features/library/upload.ts';

const PIECE = 10;
const file = new File([Uint8Array.from({ length: 95 }, (_, i) => i)], 'Hindi.mp3');

let timers: FakeTimers;
let stop: AbortController;
let parts: number[];
/** The server: what it got, and what goes wrong with it. */
let got: Map<number, number[]>;
let ids: number;
let fault: (n: number) => ApiError | null;
let most: number;
let now: number;
let removed: string[];
let isDone: boolean;

const wire: Wire = {
  add: async () => ({ id: `sound-${++ids}`, piece: PIECE }),
  async piece(_id, n, body, signal) {
    most = Math.max(most, ++now);
    await Promise.resolve();
    now--;
    signal.throwIfAborted();
    const error = fault(n);
    if (error) throw error;
    got.set(n, [...new Uint8Array(await body.arrayBuffer())]);
  },
  async done() {
    isDone = true;
  },
  remove: async (id) => void removed.push(id),
};
const bytes = () => [...got].sort(([a], [b]) => a - b).flatMap(([, piece]) => piece);

beforeEach(() => {
  timers = new FakeTimers();
  stop = new AbortController();
  [parts, removed, got] = [[], [], new Map()];
  [ids, most, now, isDone] = [0, 0, 0, false];
  fault = () => null;
});
/** Lets everything happen that is due, with time running. */
async function settle(work: Promise<unknown>) {
  let over = false;
  const end = () => {
    over = true;
  };
  work.then(end, end);
  for (let i = 0; i < 1000 && !over; i++) {
    // Reading a file takes a turn of its own.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (i % 5 === 4) timers.advance(1000);
  }
  expect(over).toBe(true);
}

it('comes in pieces, three at a time after the first, and says how far it is', async () => {
  const upload = new Upload(file, wire, timers);
  fault = (n) => {
    if (n > 0) expect(got.has(0), 'the first alone').toBe(true);
    return null;
  };
  await upload.go(stop.signal, (part) => parts.push(part));
  expect(bytes()).toEqual(Array.from({ length: 95 }, (_, i) => i));
  expect(isDone).toBe(true);
  expect(most).toBe(3);
  // Only what's there counts, not what's on its way.
  expect(parts).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => n / 10));
});

it('sends a lost piece again by itself, and waits as long as Sang says', async () => {
  let lost = 2;
  const asked: number[] = [];
  fault = (n) => {
    if (n !== 4 || lost-- <= 0) return null;
    asked.push(timers.now());
    return new ApiError('slow_down', 'Wait', { wait: 60 });
  };
  const work = new Upload(file, wire, timers).go(stop.signal, () => {});
  await settle(work);
  await work;
  expect(bytes()).toHaveLength(95);
  expect((asked[1] ?? 0) - (asked[0] ?? 0)).toBeGreaterThanOrEqual(60_000);
});

it('gives up when the connection stays away, and goes on from there later', async () => {
  const upload = new Upload(file, wire, timers);
  fault = (n) => (n >= 6 ? new ApiError('offline', 'No connection') : null);
  const work = upload.go(stop.signal, () => {});
  await settle(work);
  await expect(work).rejects.toMatchObject({ code: 'offline' });
  expect(isDone).toBe(false);

  const had = got.size;
  got.clear();
  fault = () => null;
  await upload.go(stop.signal, () => {});
  expect(got.size).toBe(10 - had);
  expect([ids, isDone]).toEqual([1, true]);
});

it('starts over when Sang let go of it in between', async () => {
  const upload = new Upload(file, wire, timers);
  fault = (n) => (n === 3 ? new ApiError('gone', 'Not there any more') : null);
  await expect(upload.go(stop.signal, () => {})).rejects.toMatchObject({ code: 'gone' });
  fault = () => null;
  got.clear();
  await upload.go(stop.signal, () => {});
  expect([ids, bytes().length]).toEqual([2, 95]);
});

it('stops at once when it isn’t sound, and leaves nothing behind when it’s cancelled', async () => {
  const upload = new Upload(file, wire, timers);
  fault = () => new ApiError('bad_input', 'That isn’t a sound file');
  await expect(upload.go(stop.signal, () => {})).rejects.toMatchObject({ code: 'bad_input' });
  expect(got.size).toBe(0);

  fault = (n) => {
    if (n === 5) stop.abort();
    return null;
  };
  await expect(upload.go(stop.signal, () => {})).rejects.toThrow();
  await upload.forget();
  await upload.forget();
  expect(removed).toEqual(['sound-1']);
  expect(isDone).toBe(false);
});
