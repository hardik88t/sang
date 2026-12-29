import { describe, expect, it } from 'vitest';
import { evenly } from '../src/file.ts';
import { pour, replyFor } from '../src/serve.ts';
import { type Counted, cleanUp, DAY, makeRoom, staysUntil } from '../src/space.ts';
import { sure } from '../src/sure.ts';
import { bytesOf, memoryBucket, sum } from './kit.ts';

const NOW = 1_000 * DAY;
let n = 0;
const film = (more: Partial<Counted> = {}): Counted => ({
  id: `f${++n}`,
  size: 10,
  trusted: false,
  pinned: false,
  until: NOW + DAY,
  since: NOW - DAY,
  usedAt: 0,
  busy: false,
  print: null,
  failed: false,
  wanted: true,
  ...more,
});
const room = (films: Counted[], need: number, trusted = true) =>
  makeRoom(films, { limit: 100, need, now: NOW, trusted });

describe('making room', () => {
  it('lets films stay a day, or a week for trusted people', () => {
    expect([staysUntil(0, false), staysUntil(0, true)]).toEqual([DAY, 7 * DAY]);
  });

  it('clears those whose time is over, but not one being watched or worked on [Q-219, Q-221]', () => {
    const [over, used, busy, forever] = [
      film({ until: NOW - 1 }),
      film({ until: NOW - 1, usedAt: NOW - 60_000 }),
      film({ until: NOW - 1, busy: true }),
      film({ until: null }),
    ];
    expect(room([over, used, busy, forever], 0)).toEqual({ go: [over.id], fits: true });
  });

  it('then the oldest of others down to half, then the oldest of anyone down to 80 % [Q-219, Q-220, Q-221]', () => {
    const others = [film({ since: 3, size: 20 }), film({ since: 1, size: 20 }), film({ since: 2, size: 20 })];
    expect(room(others, 10).go).toEqual([sure(others[1]).id]);
    const trusted = [film({ trusted: true, since: 2, size: 30 }), film({ trusted: true, since: 1, size: 30 })];
    expect(room(trusted, 20)).toEqual({ go: [], fits: true });
    expect(room(trusted, 21).go).toEqual([sure(trusted[1]).id]);
  });

  it('never a pinned one, and nothing at all when it wouldn’t fit anyway [Q-221, Q-222]', () => {
    const pinned = film({ pinned: true, size: 60 });
    const old = film({ size: 20 });
    expect(room([pinned, old], 30)).toEqual({ go: [old.id], fits: true });
    expect(room([pinned, old], 50)).toEqual({ go: [], fits: false });
  });

  it('never a trusted person’s for a film of someone who isn’t', () => {
    const trusted = [film({ trusted: true, size: 30 }), film({ trusted: true, size: 30 })];
    expect(room(trusted, 21, false)).toEqual({ go: [], fits: false });
    expect(room(trusted, 20, false)).toEqual({ go: [], fits: true });
    const other = film({ size: 15 });
    expect(room([...trusted, other], 20, false)).toEqual({ go: [other.id], fits: true });
  });
});

it('cleans up what’s past, failed, there twice or in nobody’s Library', () => {
  const past = film({ until: NOW - 1 });
  const failed = film({ failed: true });
  const first = film({ print: 'x', since: 1 });
  const second = film({ print: 'x', since: 2 });
  const nobody = film({ wanted: false });
  const kept = [
    film(),
    film({ wanted: false, pinned: true }),
    film({ failed: true, busy: true }),
    film({ wanted: false, since: NOW - 1000 }),
  ];
  expect(cleanUp([past, failed, second, first, nobody, ...kept], NOW)).toEqual({
    past: [past.id],
    failed: [failed.id],
    twice: [{ id: second.id, same: first.id }],
    unwanted: [nobody.id],
  });
});

it('keeps the younger of two alike when the time of the older is over [Q-223]', () => {
  const [older, younger] = [film({ until: NOW - 1, since: 1, print: 'p' }), film({ print: 'p' })];
  expect(cleanUp([older, younger], NOW)).toMatchObject({ past: [older.id], twice: [] });
});

describe('handing out a film', () => {
  const film_ = { size: 1000, type: 'video/mp4', tag: 'v1' };
  const ask = (range: string | null, more = {}) =>
    replyFor({ method: 'GET', range, ifRange: null, ifNoneMatch: null, ...more }, film_);
  it.each([
    [null, 200, 0, 999],
    ['bytes=0-', 206, 0, 999],
    ['bytes=10-19', 206, 10, 19],
    ['bytes=990-2000', 206, 990, 999],
    ['bytes=-5', 206, 995, 999],
    ['bytes=-5000', 206, 0, 999],
    ['bytes=5-1', 200, 0, 999],
    ['bytes=1-2,5-6', 200, 0, 999],
    ['bytes=1000-', 416, 0, -1],
    ['bytes=-0', 416, 0, -1],
  ])('%s', (range, status, from, to) => {
    expect(ask(range)).toMatchObject({ status, from, to });
  });

  it('never glues two versions together', () => {
    expect(ask('bytes=10-19', { ifRange: '"v1"' }).status).toBe(206);
    expect(ask('bytes=10-19', { ifRange: '"v0"' }).status).toBe(200);
    expect(ask(null, { ifNoneMatch: '"v0", "v1"' }).status).toBe(304);
    expect(ask('bytes=10-19').headers).toMatchObject({
      'Content-Range': 'bytes 10-19/1000',
      'Content-Length': '10',
      ETag: '"v1"',
    });
  });

  it('reads across objects, and stops when the reader leaves', async () => {
    const bucket = memoryBucket();
    const bytes = bytesOf(1000);
    const file = { ...evenly('f', 1000, 100), head: 70 };
    for (let i = 0, at = 0; at < 1000; i++) {
      const end = i ? at + 100 : 70;
      await bucket.put(`f/${String(i).padStart(5, '0')}`, bytes.slice(at, end));
      at = end;
    }
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    void pour(bucket, file, 60, 501, writable);
    expect(sum(new Uint8Array(await new Response(readable).arrayBuffer()))).toBe(sum(bytes.slice(60, 502)));

    const left = new TransformStream<Uint8Array, Uint8Array>();
    const done = pour(bucket, file, 0, 999, left.writable);
    const reader = left.readable.getReader();
    await reader.read();
    await reader.cancel();
    await done;

    bucket.files.delete('f/00003');
    const short = new TransformStream<Uint8Array, Uint8Array>();
    void pour(bucket, file, 0, 999, short.writable);
    await expect(new Response(short.readable).arrayBuffer()).rejects.toThrow();
  });
});
