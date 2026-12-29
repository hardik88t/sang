import { beforeEach, describe, expect, it } from 'vitest';
import type { FilmFacts } from '../src/book.ts';
import { sure } from '../src/sure.ts';
import { CHUNK, filmBytes } from '../src/testing.ts';
import { bytesOf, sum, until } from './kit.ts';
import { asMp4, copy, film, fresh, isMkv, kept, mkv, nothingLeft, SIZE, site, w } from './stage.ts';

describe('a link that stops partway', () => {
  // At the usual speed a busy machine makes each connection look like one that crawls, and it's dropped.
  beforeEach(() => fresh({ times: 20 }));

  const stops = (after: number) => ({
    bytes: mkv,
    behave: ({ from }: { from: number }) => (from >= after ? { status: 410 } : {}),
  });
  const AT = 7 * CHUNK;
  const half = async (): Promise<FilmFacts & { id: string }> => {
    site.films.set('/other', stops(AT));
    const job = await w.start(copy('/other'), isMkv);
    expect(await w.over(job)).toMatchObject({ state: 'failed', why: 'link_gone' });
    return film() as FilmFacts & { id: string };
  };

  it('leaves the half that came, to watch [Q-173]', async () => {
    const it = await half();
    const { came } = sure(it.half);
    // Those that were still on their way when the link said no came too.
    expect(came).toBe(7);
    expect(it).toMatchObject({ state: 'part', half: { format: 'mkv', file: { size: SIZE } } });
    expect(it.seconds).toBeCloseTo((2400 * came * CHUNK) / SIZE, 0);
    nothingLeft();
  });

  it('goes on from there with a new link to the same file, getting only the rest [Q-173]', async () => {
    const { half: had } = await half();
    site.asked.length = 0;
    site.films.set('/new', { bytes: mkv });
    const job = await w.start(copy('/new', { half: had }), isMkv);
    expect((await w.over(job)).state).toBe('done');
    expect(film()).toMatchObject({ state: 'ready', half: null });
    expect(kept()).toBe(sum(asMp4(mkv)));
    // The first request only compares the end of what's here.
    expect(site.asked.slice(1).every((a) => a.from >= sure(had).came * CHUNK)).toBe(true);
    nothingLeft();
  });

  it('won’t mix it with another film of the same size', async () => {
    const { half: had } = await half();
    site.films.set('/new', { bytes: filmBytes('mkv', bytesOf(SIZE, 99)) });
    const before = kept();
    expect(await w.over(await w.start(copy('/new', { half: had }), isMkv))).toMatchObject({
      state: 'failed',
      why: 'link_changed',
    });
    expect(film().state).toBe('part');
    expect(kept()).toBe(before);
    nothingLeft();
  });

  it('keeps the longer half when the new link stops too', async () => {
    const { half: had } = await half();
    site.films.set('/new', { ...stops(11 * CHUNK), noRanges: false });
    expect((await w.over(await w.start(copy('/new', { half: had }), isMkv))).state).toBe('failed');
    expect(film()).toMatchObject({ state: 'part', half: {} });
    expect(sure(film().half).came).toBeGreaterThan(7);
    nothingLeft();
  });

  it('keeps the half as it was when going on is called off', async () => {
    const { half: had } = await half();
    const before = kept();
    site.films.set('/new', { bytes: mkv, behave: ({ from }) => (from >= 9 * CHUNK ? { silentAfter: 0 } : {}) });
    const job = await w.start(copy('/new', { half: had }), isMkv);
    await until(() => w.bucket.files.has(`${sure(had).file.base}/00008`));
    await sure(w.places.get(job)).runner.cancel();
    await w.over(job);
    await until(() => !w.bucket.files.has(`${sure(had).file.base}/00008`));
    expect(kept()).toBe(before);
    expect([...w.bucket.files.keys()].filter((k) => k.startsWith(`${sure(had).file.base}/`)).length).toBe(
      sure(had).came,
    );
  });

  it('isn’t worth keeping when it’s only a few minutes [Q-172]', async () => {
    site.films.set('/other', stops(2 * CHUNK));
    expect(await w.over(await w.start(copy('/other'), isMkv))).toMatchObject({ state: 'failed', why: 'link_gone' });
    expect(film().state).toBeUndefined();
    nothingLeft();
  });

  it('has the index an MP4 keeps at its end', async () => {
    // moov after mdat: ftyp, mdat, moov.
    const late = bytesOf(SIZE, 8);
    const view = new DataView(late.buffer);
    const box = (at: number, size: number, name: string) => {
      view.setUint32(at, size);
      late.set(new TextEncoder().encode(name), at + 4);
    };
    box(0, 24, 'ftyp');
    box(24, SIZE - 24 - 5000, 'mdat');
    box(SIZE - 5000, 5000, 'moov');
    site.films.set('/film', {
      bytes: late,
      behave: ({ from, to }) => (from >= AT && (to ?? 0) - from !== 4999 ? { status: 410 } : {}),
    });
    const seen: { size: number; spans: { at: number; size: number }[] }[] = [];
    await w.over(
      await w.start(copy(), {
        setUp: (converter) => {
          converter.fullSize = SIZE;
          converter.behave = (task) => {
            if (task.do === 'film') seen.push(task.in);
          };
        },
      }),
    );
    expect(seen).toMatchObject([{ size: SIZE, spans: [{ at: 0 }, { at: SIZE - 5000, size: 5000 }] }]);
    expect(film().half?.tail).toMatchObject({ at: SIZE - 5000 });
    nothingLeft();
  });
});
