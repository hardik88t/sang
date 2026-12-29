// Films that come in many pieces: a zip's, and a stream's.

import { createCipheriv, randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { siteOf } from '../src/site.ts';
import { sure } from '../src/sure.ts';
import { aLook, audio, CHUNK, type Converter, filmBytes } from '../src/testing.ts';
import { listZip } from '../src/zip.ts';
import { bytesOf, type FilmSite, filmSite, sum, until } from './kit.ts';
import { type World, world } from './world.ts';

let site: FilmSite;
let w: World;
beforeAll(async () => {
  site = await filmSite();
});
afterAll(() => site.stop());
beforeEach(() => {
  site.reset();
  w = world();
});
afterEach(() => {
  w.stop();
  expect(w.reports).toEqual([]);
});

const join = (parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
const settled = (id: string, which = w) =>
  until(() => {
    const kept = sure(which.places.get(id)).store.kept.get('job');
    return !kept || (JSON.parse(kept) as { settled: boolean }).settled;
  });

// ---------- Zips ----------

interface InZip {
  name: string;
  bytes: Uint8Array;
  squeezed?: boolean;
}

/** `big`: with every size and place written the way zips over 4 GB do. */
function zip(files: InZip[], { big = false } = {}): Uint8Array {
  const out: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const body = f.squeezed ? deflateRawSync(f.bytes) : f.bytes;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(f.squeezed ? 8 : 0, 8);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(9, 28); // the header's own extra, which only it tells of
    out.push(head, name, new Uint8Array(9), body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(f.squeezed ? 8 : 0, 10);
    const extra = big ? Buffer.alloc(28) : Buffer.alloc(0);
    if (big) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(f.bytes.length), 4);
      extra.writeBigUInt64LE(BigInt(body.length), 12);
      extra.writeBigUInt64LE(BigInt(at), 20);
    }
    c.writeUInt32LE(big ? 0xffffffff : body.length, 20);
    c.writeUInt32LE(big ? 0xffffffff : f.bytes.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(extra.length, 30);
    c.writeUInt32LE(big ? 0xffffffff : at, 42);
    list.push(c, name, extra);
    at += 30 + name.length + 9 + body.length;
  }
  const all = join(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(big ? 0xffff : files.length, 10);
  end.writeUInt32LE(big ? 0xffffffff : all.length, 12);
  end.writeUInt32LE(big ? 0xffffffff : at, 16);
  if (!big) return join([...out, all, end]);
  const bigEnd = Buffer.alloc(56);
  bigEnd.writeUInt32LE(0x06064b50, 0);
  bigEnd.writeBigUInt64LE(BigInt(all.length), 40);
  bigEnd.writeBigUInt64LE(BigInt(at), 48);
  const where = Buffer.alloc(20);
  where.writeUInt32LE(0x07064b50, 0);
  where.writeBigUInt64LE(BigInt(at + all.length), 8);
  return join([...out, all, bigEnd, where, end]);
}

const episode = (n: number) => filmBytes('mp4', bytesOf(3 * CHUNK + n * 1000, n + 20));
const show = (): InZip[] => [
  { name: 'Show/', bytes: new Uint8Array() },
  { name: 'Show/Episode 10.mp4', bytes: episode(10) },
  { name: 'Show/Episode 2.mp4', bytes: episode(2), squeezed: true },
  { name: 'Show/Episode 1.mp4', bytes: episode(1) },
  { name: 'Show/readme.txt', bytes: new Uint8Array(50) },
  { name: '__MACOSX/Show/._Episode 1.mp4', bytes: new Uint8Array(50) },
];
const list = async (path = '/show.zip') =>
  (
    await listZip(siteOf({ kind: 'link', url: site.url(path) }, { fetch: fetch as never, anywhere: true }), {
      most: 1e9,
      signal: new AbortController().signal,
    })
  ).films;

describe('a zip', () => {
  it.each([[false], [true]])('lists its films in watching order (written for over 4 GB: %s) [Q-260]', async (big) => {
    site.films.set('/show.zip', { bytes: zip(show(), { big }) });
    expect((await list()).map((f) => [f.name, f.size, f.squeezed])).toEqual([
      ['Show/Episode 1.mp4', episode(1).length, false],
      ['Show/Episode 2.mp4', episode(2).length, true],
      ['Show/Episode 10.mp4', episode(10).length, false],
    ]);
  });

  it.each([
    ['zip_empty', { bytes: zip([{ name: 'a.txt', bytes: new Uint8Array(9) }]) }],
    ['zip_broken', { bytes: zip(show()).slice(0, -100) }],
    ['link_whole_only', { bytes: zip(show()), noRanges: true }],
  ])('says %s', async (code, file) => {
    site.films.set('/show.zip', file);
    await expect(list()).rejects.toMatchObject({ code });
  });

  it('gives its films one by one, the first long before the last [Q-264]', async () => {
    site.films.set('/show.zip', { bytes: zip(show()) });
    const id = await w.start({ kind: 'zip', url: site.url('/show.zip'), films: await list() }, { film: 'zip' });
    expect(await w.over(id)).toMatchObject({ state: 'done', pct: 100 });
    for (const [n, at] of [
      [1, 3],
      [2, 2],
      [10, 1],
    ] as const)
      expect(sum(w.bucket.whole(sure(sure(w.films.get(`zip/${at}`)).file))), `episode ${n}`).toBe(sum(episode(n)));
    // While one is made into an MP4 the next comes in, so the second and third may end in any order.
    const [first, ...later] = ['zip/3', 'zip/2', 'zip/1'].map((film) =>
      sure(sure([...w.notes.values()].find((j) => j.film === film)).endedAt),
    );
    expect(first).toBeLessThan(Math.max(...later));
    await settled(id);
    expect(w.bucket.rows().filter((k) => k.startsWith('work/'))).toEqual([]);
  });

  it('leaves the films that came when its link stops', async () => {
    const bytes = zip(show());
    site.films.set('/show.zip', { bytes });
    const films = await list();
    site.films.set('/show.zip', {
      bytes,
      behave: ({ from }) => (from >= sure(films[0]).at || from < 4 ? {} : { status: 410 }),
    });
    const id = await w.start({ kind: 'zip', url: site.url('/show.zip'), films }, { film: 'zip' });
    expect((await w.over(id)).state).toBe('done');
    expect(sure(w.films.get('zip/3')).state).toBe('ready');
    expect(sure(w.films.get('zip/1')).state).toBeUndefined();
    expect([...w.notes.values()].filter((n) => n.parent === id).map((n) => n.why)).toEqual([
      null,
      'link_gone',
      'link_gone',
    ]);
  });

  it('takes its films with it when it’s called off', async () => {
    site.films.set('/show.zip', { bytes: zip(show()) });
    const films = await list();
    site.films.set('/show.zip', { bytes: zip(show()), behave: () => ({ bytesPerMs: 2000 }) });
    const id = await w.start({ kind: 'zip', url: site.url('/show.zip'), films }, { film: 'zip' });
    await until(() => [...w.notes.values()].some((n) => n.parent === id && n.state === 'running'));
    await sure(w.places.get(id)).runner.cancel();
    await w.over(id);
    await until(() => [...w.notes.values()].every((n) => ['cancelled', 'done'].includes(n.state)));
    for (const n of w.notes.keys()) await settled(n);
    expect(w.bucket.rows()).toEqual([]);
  });

  it('starts no film twice, whenever a restart happens', async () => {
    site.films.set('/show.zip', { bytes: zip(show()) });
    const films = await list();
    await Promise.all(
      Array.from({ length: 14 }, async (_x, i) => {
        const one = world({ times: 1500 });
        const when = `restart after write ${i + 1}`;
        one.restartAt = (job, n) => job === 'job1' && n === i + 1;
        void one.start({ kind: 'zip', url: site.url('/show.zip'), films }, { film: 'zip' });
        await until(() => one.notes.has('job1'));
        expect((await one.over('job1')).state, when).toBe('done');
        const sizes = ['zip/3', 'zip/2', 'zip/1'].map((f) => one.films.get(f)?.file?.size);
        expect(one.notes.size, when).toBe(4);
        expect(sizes, when).toEqual([episode(1).length, episode(2).length, episode(10).length]);
        one.stop();
      }),
    );
  }, 20_000);
});

// ---------- Streams ----------

const ts = (size: number, seed: number) => {
  const b = bytesOf(size * 188, seed);
  for (let i = 0; i < b.length; i += 188) b[i] = 0x47;
  return b;
};
const PIECES = Array.from({ length: 12 }, (_, i) => ts(100 + i * 37, i + 1));

function stream({ key = null as Buffer | null, holes = false } = {}) {
  site.films.set('/s/list.m3u8', {
    bytes: new TextEncoder().encode('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=1280x720\nhd.m3u8\n'),
  });
  site.films.set('/s/hd.m3u8', {
    bytes: new TextEncoder().encode(
      `#EXTM3U\n${key ? '#EXT-X-KEY:METHOD=AES-128,URI="key"\n' : ''}${PIECES.map((_, i) => `#EXTINF:6,\n${i}.ts\n`).join('')}#EXT-X-ENDLIST\n`,
    ),
  });
  if (key) site.films.set('/s/key', { bytes: new Uint8Array(key) });
  PIECES.forEach((p, i) => {
    if (holes && i === 5) return;
    const iv = Buffer.alloc(16);
    iv.writeUInt32BE(i, 12);
    const c = key && createCipheriv('aes-128-cbc', key, iv);
    site.films.set(`/s/${i}.ts`, {
      bytes: c ? new Uint8Array(Buffer.concat([c.update(p), c.final()])) : p,
      noRanges: true,
    });
  });
  return { kind: 'copy' as const, source: { kind: 'link' as const, url: site.url('/s/list.m3u8') } };
}
const hls = (box: Converter) => {
  box.look = aLook({ audio: [audio('aac')] });
};
const wanted = sum(join([new TextEncoder().encode('MP4:'), ...PIECES]));

describe('a stream', () => {
  it.each([[null], [randomBytes(16)]])('is saved as one film', async (key) => {
    const id = await w.start(stream({ key }), { setUp: hls });
    expect((await w.over(id)).state).toBe('done');
    expect(w.films.get('film')).toMatchObject({ state: 'ready', type: 'video/mp4' });
    expect(sum(w.bucket.whole(sure(sure(w.films.get('film')).file)))).toBe(wanted);
    await settled(id);
    expect(w.bucket.rows().every((k) => k.startsWith('films/'))).toBe(true);
  });

  it('says so when pieces of it are gone, or there’s no converter', async () => {
    expect(await w.over(await w.start(stream({ holes: true }), { setUp: hls }))).toMatchObject({
      state: 'failed',
      why: 'stream_holes',
    });
    expect(await w.over(await w.start(stream(), { film: 'b', hasBox: false }))).toMatchObject({
      state: 'failed',
      why: 'converter_off',
    });
    await settled('job1');
    expect(w.bucket.rows()).toEqual([]);
  });

  it('can have its pieces in one file, also when the site always sends all of it', async () => {
    const ask = stream();
    let at = 0;
    const list = PIECES.map((p) => {
      const line = `#EXTINF:6,\n#EXT-X-BYTERANGE:${p.length}@${at}\nall.ts\n`;
      at += p.length;
      return line;
    });
    site.films.set('/s/hd.m3u8', { bytes: new TextEncoder().encode(`#EXTM3U\n${list.join('')}#EXT-X-ENDLIST\n`) });
    for (const noRanges of [false, true]) {
      site.films.set('/s/all.ts', { bytes: join(PIECES), noRanges });
      const film = noRanges ? 'b' : 'film';
      expect((await w.over(await w.start(ask, { film, setUp: hls }))).state).toBe('done');
      expect(sum(w.bucket.whole(sure(sure(w.films.get(film)).file)))).toBe(wanted);
    }
  });

  it('isn’t held in memory when its key or list never ends', async () => {
    const ask = stream({ key: randomBytes(16) });
    site.films.set('/s/key', { bytes: new Uint8Array(2000) });
    expect(await w.over(await w.start(ask, { setUp: hls }))).toMatchObject({ state: 'failed', why: 'not_video' });
    site.films.set('/s/list.m3u8', { bytes: new TextEncoder().encode(`#EXTM3U\n${'#'.repeat(9 * 1024 * 1024)}`) });
    const again = await w.over(await w.start(ask, { film: 'b', setUp: hls }));
    expect(again).toMatchObject({ state: 'failed', why: 'not_video' });
  });

  it('loses nothing to a restart, and has nothing twice', async () => {
    const ask = stream();
    await w.over(await w.start(ask, { setUp: hls }));
    const { writes } = sure(w.places.get('job1'));
    expect(writes).toBeGreaterThan(8);
    await Promise.all(
      Array.from({ length: writes }, async (_x, i) => {
        const one = world({ times: 1500 });
        const when = `restart after write ${i + 1}`;
        one.restartAt = (_job, n) => n === i + 1;
        void one.start(ask, { setUp: hls });
        await until(() => one.notes.has('job1'));
        expect((await one.over('job1')).state, when).toBe('done');
        expect(sum(one.bucket.whole(sure(sure(one.films.get('film')).file))), when).toBe(wanted);
        one.stop();
      }),
    );
  }, 20_000);
});
