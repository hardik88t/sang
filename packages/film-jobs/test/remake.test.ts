import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { evenly, keyOf } from '../src/file.ts';
import type { Ask } from '../src/job.ts';
import { sure } from '../src/sure.ts';
import { aLook, audio, CHUNK, type Converter, filmBytes } from '../src/testing.ts';
import { bytesOf, sum, until } from './kit.ts';
import { type World, world } from './world.ts';

const SIZE = 6 * CHUNK + 77;
const was = evenly('films/film/was', SIZE, CHUNK);
const bytes = bytesOf(SIZE, 4);

let w: World;
const withFilm = async (which: World) => {
  for (let n = 0; n * CHUNK < SIZE; n++)
    await which.bucket.put(keyOf(was.base, n), bytes.slice(n * CHUNK, (n + 1) * CHUNK));
  await which.bucket.put('films/film/en.vtt', new TextEncoder().encode('WEBVTT'));
  which.films.set('film', {
    id: 'film',
    state: 'ready',
    file: was,
    captions: [{ key: 'films/film/en.vtt', language: 'en', title: null, isDefault: true, forced: false }],
    poster: null,
  });
};
beforeEach(async () => {
  w = world();
  await withFilm(w);
});
afterEach(() => {
  w.stop();
  expect(w.reports).toEqual([]);
});

const goal = { height: 720 as const, everywhere: false, most: 8e9 };
const shrink = (which = w, more: Partial<Extract<Ask, { kind: 'shrink' }>> = {}): Ask => ({
  kind: 'shrink',
  of: 'film',
  from: was,
  goal,
  captions: sure(sure(which.films.get('film')).captions),
  ...more,
});
// 2400 seconds at 100 bytes is 240 KB: less than the film's 390.
const usual = (box: Converter) => {
  box.perSecond = 100;
};
const job = (id: string, which = w) => sure(which.places.get(id));
const pieces = (box: Converter) => box.done.flatMap((t) => (t.do === 'piece' ? [t.from] : []));
const settled = (id: string, which = w) =>
  until(() => {
    const kept = job(id, which).store.kept.get('job');
    return !kept || (JSON.parse(kept) as { settled: boolean }).settled;
  });
const only = (which = w) => {
  const used = [...which.films.values()]
    .flatMap((f) => [f.file?.base, f.poster, ...(f.captions ?? []).map((c) => c.key)])
    .filter(Boolean)
    .sort();
  expect(which.bucket.rows()).toEqual([...new Set(used)]);
};

describe('making a film smaller', () => {
  it('works in pieces, and puts the small one in its place [Q-168]', async () => {
    const id = await w.start(shrink(), { setUp: usual });
    expect(await w.over(id)).toMatchObject({ state: 'done' });
    const film = sure(w.films.get('film'));
    expect(film).toMatchObject({ state: 'ready', type: 'video/mp4', height: 720, seconds: 2400 });
    expect(sure(film.file).size).toBeLessThan(SIZE);
    expect(sure(film.captions).map((c) => c.key)).toEqual(['films/film/en.vtt']);
    expect(pieces(job(id).box)).toEqual([0, 180, 360, 540, 720, 900, 1080, 1260, 1440, 1620, 1800, 1980, 2160]);
    // The film can be watched all the while, and what it was goes when it's replaced.
    await settled(id);
    only();
  });

  it('or keeps both, each with captions of its own', async () => {
    const id = await w.start(shrink(), { film: 'small', setUp: usual });
    expect((await w.over(id)).state).toBe('done');
    expect(sum(w.bucket.whole(sure(sure(w.films.get('film')).file)))).toBe(sum(bytes));
    const small = sure(w.films.get('small'));
    expect(small.captions).toMatchObject([{ language: 'en' }]);
    expect(sure(sure(small.captions)[0]).key).not.toBe('films/film/en.vtt');
    expect(small.poster).toBeTruthy();
    await settled(id);
    only();
  });

  it('stops early when it isn’t getting any smaller', async () => {
    const id = await w.start(shrink(), {
      setUp: (box) => {
        box.perSecond = 200;
      },
    });
    expect(await w.over(id)).toMatchObject({ state: 'failed', why: 'no_smaller', canGoOn: false });
    expect(pieces(job(id).box).length).toBeLessThan(5);
    expect(sum(w.bucket.whole(sure(sure(w.films.get('film')).file)))).toBe(sum(bytes));
    await settled(id);
    only();
  });

  it('gives later pieces what the ones before didn’t use, to fit in a size', async () => {
    const rates: number[] = [];
    const id = await w.start(shrink(w, { goal: { everywhere: false, most: 300_000_000 } }), {
      setUp: (box) => {
        usual(box);
        box.behave = (t) => {
          if (t.do === 'piece') rates.push(t.rate);
        };
      },
    });
    expect((await w.over(id)).state).toBe('done');
    expect(rates[0]).toBeGreaterThan(700);
    expect(sure(rates.at(-1))).toBeGreaterThan(sure(rates[0]));
  });

  it.each([
    ['too_long_to_fit', { goal: { everywhere: false, most: 20_000_000 } }, aLook()],
    ['no_length', {}, aLook({ seconds: 0 })],
    ['colours_unknown', {}, aLook({ picture: { ...sure(aLook().picture), profile5: true } })],
  ])('says %s before hours of work', async (why, more, look) => {
    const id = await w.start(shrink(w, more), {
      setUp: (box) => {
        box.look = look;
      },
    });
    expect(await w.over(id)).toMatchObject({ state: 'failed', why });
    expect(pieces(job(id).box)).toEqual([]);
  });

  it('costs one piece when the converter dies, and gets by with less after that', async () => {
    const id = await w.start(shrink(), {
      setUp: (box) => {
        usual(box);
        box.behave = (t, n) => (t.do === 'piece' && t.from === 900 && n <= 2 ? 'dies' : undefined);
      },
    });
    expect((await w.over(id)).state).toBe('done');
    const { box } = job(id);
    expect(pieces(box).length).toBe(13);
    expect(box.starts).toEqual(['small', 'less', 'less']);
  });

  it('counts converter time, and stops at the month’s limit with its pieces kept', async () => {
    // It runs out while the second piece is made, however long the first took on this machine.
    const id = await w.start(shrink(), {
      setUp: (box) => {
        usual(box);
        box.behave = (t) => {
          if (t.do === 'piece' && t.from > 0) w.budget = Math.min(w.budget, 0.001);
          return undefined;
        };
      },
    });
    expect(await w.over(id)).toMatchObject({ state: 'failed', why: 'budget_spent', canGoOn: true });
    expect(pieces(job(id).box)).toHaveLength(2);
    expect(w.spent).toBeGreaterThan(0);
    // A new month.
    job(id).box.behave = () => undefined;
    w.budget = 1e9;
    expect(await job(id).runner.retry()).toBe(true);
    await until(() => sure(w.notes.get(id)).state === 'done');
    expect(new Set(pieces(job(id).box)).size).toBe(13);
    expect(pieces(job(id).box).length).toBe(13);
    await settled(id);
    only();
  });

  it('begins no film when only the time for quick work is left, and finishes one whose picture is all made', async () => {
    w.spare = Infinity;
    const none = await w.start(shrink(), { setUp: usual });
    expect(await w.over(none)).toMatchObject({ state: 'failed', why: 'budget_spent' });
    expect(pieces(job(none).box)).toEqual([]);
    await settled(none);
    w.spare = 0;
    const id = await w.start(shrink(), {
      setUp: (box) => {
        usual(box);
        box.behave = (t) => {
          if (t.do === 'sound') w.spare = Infinity;
          return undefined;
        };
      },
    });
    expect(await w.over(id)).toMatchObject({ state: 'done' });
  });

  it('can go on after it failed for good, or be given up, which leaves nothing', async () => {
    let broken = true;
    const id = await w.start(shrink(), {
      setUp: (box) => {
        usual(box);
        box.behave = (t) => (broken && t.do === 'piece' && t.from >= 540 ? 'dies' : undefined);
      },
    });
    expect(await w.over(id)).toMatchObject({ state: 'failed', why: 'converter_down', canGoOn: true });
    await settled(id);
    expect(await job(id).runner.retry()).toBe(true);
    await until(() => sure(w.notes.get(id)).state === 'failed');
    broken = false;
    await settled(id);
    expect(await job(id).runner.cancel()).toBe(true);
    await until(() => sure(w.notes.get(id)).state === 'cancelled');
    await settled(id);
    only();
    expect(await job(id).runner.retry()).toBe(false);
  });

  it('keeps nothing of a failed one for longer than a day', async () => {
    w.stop();
    w = world({ times: 20_000_000 / 10 });
    await withFilm(w);
    const id = await w.start(shrink(), {
      setUp: (box) => {
        usual(box);
        box.behave = (t) => (t.do === 'join' ? 'dies' : undefined);
      },
    });
    await w.over(id);
    await until(() => job(id).store.kept.size === 0);
    only();
    expect(await job(id).runner.note()).toBe(null);
  });

  it('loses nothing to a restart, whenever it happens', async () => {
    await w.over(await w.start(shrink(), { film: 'small', setUp: usual }));
    const want = sum(w.bucket.whole(sure(sure(w.films.get('small')).file)));
    const { writes } = job('job1');
    await Promise.all(
      Array.from({ length: writes }, async (_x, i) => {
        const one = world({ times: 1500 });
        await withFilm(one);
        const when = `restart after write ${i + 1}`;
        one.restartAt = (_job, n) => n === i + 1;
        void one.start(shrink(one), { film: 'small', setUp: usual });
        await until(() => one.notes.has('job1'));
        expect((await one.over('job1')).state, when).toBe('done');
        await settled('job1', one);
        expect(sum(one.bucket.whole(sure(sure(one.films.get('small')).file))), when).toBe(want);
        // At most what it was doing is done again.
        expect(pieces(job('job1', one).box).length, when).toBeLessThanOrEqual(14);
        only(one);
        expect(one.reports).toEqual([]);
        one.stop();
      }),
    );
  }, 30_000);

  it('leaves the film as it was, whenever it’s called off [Q-169]', async () => {
    await w.over(await w.start(shrink(), { setUp: usual }));
    const { writes } = job('job1');
    await Promise.all(
      Array.from({ length: writes - 2 }, async (_x, i) => {
        const one = world({ times: 1500 });
        await withFilm(one);
        const when = `called off after write ${i + 2}`;
        let called = false;
        one.restartAt = (id, n) => {
          if (n >= i + 2 && !called) {
            called = true;
            void job(id, one).runner.cancel();
          }
          return false;
        };
        await one.start(shrink(one), { setUp: usual });
        const { state } = await one.over('job1');
        await settled('job1', one);
        const film = sure(one.films.get('film'));
        if (sure(film.file).base === was.base) expect(state, when).toBe('cancelled');
        expect(one.bucket.whole(sure(film.file)).length, when).toBe(sure(film.file).size);
        only(one);
        one.stop();
      }),
    );
  }, 30_000);
});

describe('a picture no browser plays', () => {
  // VP8 does play, but only in a WebM: in an MKV there's no way to keep it.
  it.each(['mpeg2video', 'vp8'])(
    '%s is made again in H.264, with its captions, and what came is deleted',
    async (codec) => {
      const captions = [
        { n: 0, codec: 'subrip', language: 'en', title: null, isDefault: true, forced: false, isText: true },
      ];
      const { filmSite } = await import('./kit.ts');
      const site = await filmSite();
      site.films.set('/old', { bytes: filmBytes('mkv', bytesOf(SIZE, 9)) });
      w.films.clear();
      w.bucket.files.clear();
      const goals: unknown[] = [];
      const id = await w.start(
        { kind: 'copy', source: { kind: 'link', url: site.url('/old') } },
        {
          setUp: (box) => {
            usual(box);
            box.look = aLook({
              container: 'matroska,webm',
              captions,
              audio: [audio('ac3', 6)],
              picture: { ...sure(aLook().picture), codec },
            });
            box.behave = (t) => {
              if (t.do === 'piece') goals.push(t.goal);
            };
          },
        },
      );
      expect((await w.over(id)).state).toBe('done');
      expect(w.films.get('film')).toMatchObject({ state: 'ready', type: 'video/mp4', captions: [{ language: 'en' }] });
      expect(goals[0]).toMatchObject({ everywhere: true });
      await settled(id);
      only();
      await site.stop();
    },
  );
});
