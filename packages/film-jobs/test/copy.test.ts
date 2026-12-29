import { describe, expect, it } from 'vitest';
import { messageOf } from '../src/failure.ts';
import { siteOf } from '../src/site.ts';
import { sure } from '../src/sure.ts';
import { Taker } from '../src/taker.ts';
import { aLook, audio, CHUNK } from '../src/testing.ts';
import { sum, until } from './kit.ts';
import {
  asMp4,
  copy,
  film,
  fresh,
  isMkv,
  kept,
  mkv,
  mkvLook,
  mp4,
  nothingLeft,
  SIZE,
  settled,
  site,
  w,
} from './stage.ts';
import { world } from './world.ts';

describe('copying a film', () => {
  it('keeps a film every browser plays as it came, with a poster', async () => {
    const job = await w.start(copy());
    expect(await w.over(job)).toMatchObject({ state: 'done', pct: 100, why: null });
    expect(film()).toMatchObject({
      state: 'ready',
      type: 'video/mp4',
      seconds: 2400,
      height: 1080,
      half: null,
      note: null,
    });
    expect(kept()).toBe(sum(mp4));
    expect(film().poster).toBeTruthy();
    expect(w.told.get(job)).toEqual(['queued', 'running', 'done']);
    nothingLeft();
  });

  it('keeps a WebM with VP8 in it, which plays nowhere else', async () => {
    const webm = mkv.slice();
    webm.set(new TextEncoder().encode('webm    '), 15);
    site.films.set('/webm', { bytes: webm });
    const job = await w.start(copy('/webm'), {
      setUp: (box) => {
        const picture = { ...sure(aLook().picture), codec: 'vp8' };
        box.look = aLook({ container: 'matroska,webm', audio: [audio('vorbis')], picture });
      },
    });
    expect((await w.over(job)).state).toBe('done');
    expect(film()).toMatchObject({ state: 'ready', type: 'video/webm', note: null });
    expect(kept()).toBe(sum(webm));
    nothingLeft();
  });

  it('makes an MP4 of a film browsers don’t play, with its captions, and deletes what came', async () => {
    const captions = [
      { n: 0, codec: 'subrip', language: 'en', title: null, isDefault: true, forced: false, isText: true },
      { n: 1, codec: 'hdmv_pgs_subtitle', language: 'fr', title: null, isDefault: false, forced: false, isText: false },
    ];
    const job = await w.start(copy('/other'), {
      setUp: (box) => {
        box.look = { ...mkvLook, captions };
      },
    });
    expect((await w.over(job)).state).toBe('done');
    expect(film()).toMatchObject({
      state: 'ready',
      type: 'video/mp4',
      captions: [{ language: 'en', isDefault: true }],
    });
    expect(kept()).toBe(sum(asMp4(mkv)));
    nothingLeft();
  });

  it('works without a converter: the film is kept as it came, and says so', async () => {
    const [a, b] = [
      await w.start(copy(), { hasBox: false }),
      await w.start(copy('/other'), { film: 'b', hasBox: false }),
    ];
    expect([(await w.over(a)).state, (await w.over(b)).state]).toEqual(['done', 'done']);
    expect(film()).toMatchObject({ state: 'ready', note: null });
    expect(film('b')).toMatchObject({ state: 'ready', type: 'video/x-matroska', note: 'converter_off' });
  });

  it('gives a link to a film that’s here already that film [Q-178]', async () => {
    await w.over(await w.start(copy()));
    const again = await w.start(copy('/film?another=address'), { film: 'b' });
    expect((await w.over(again)).state).toBe('done');
    expect([...w.films.keys()]).toEqual(['film', 'b→film']);
    nothingLeft();
  });

  it('isn’t fooled by a file that only starts like one that’s here', async () => {
    await w.over(await w.start(copy()));
    // As long as the film, and the same up to well past its first piece.
    const made = mp4.slice();
    made.fill(7, 2 * CHUNK);
    site.films.set('/made', { bytes: made });
    expect((await w.over(await w.start(copy('/made'), { film: 'b' }))).state).toBe('done');
    expect([...w.films.keys()]).toEqual(['film', 'b']);
    expect(kept('b')).toBe(sum(made));
    // One that sends no parts can't show that it's the same, so it's kept by itself.
    site.films.set('/whole', { bytes: mp4, noRanges: true });
    expect((await w.over(await w.start(copy('/whole'), { film: 'c' }))).state).toBe('done');
    expect(film('c')).toMatchObject({ state: 'ready', print: null });
  });

  it.each([
    ['link_gone', { behave: () => ({ status: 410 }) }],
    ['empty', { bytes: new Uint8Array() }],
    ['not_video', { bytes: new TextEncoder().encode('<!doctype html><title>Sign in</title>') }],
  ] as const)('says %s, and leaves nothing', async (why, bad) => {
    site.films.set('/film', { bytes: mp4, ...bad });
    const job = await w.start(copy());
    expect(await w.over(job)).toMatchObject({ state: 'failed', why });
    nothingLeft();
  });

  it('says there’s no room before it gets the film [Q-222]', async () => {
    w.most = SIZE - 1;
    expect(await w.over(await w.start(copy()))).toMatchObject({ state: 'failed', why: 'storage_full' });
    // Its start, and the few places that tell whether it's here already.
    expect(site.asked.length).toBe(5);
    nothingLeft();
  });

  it('stops at a film that’s too big, also when its link never said so', async () => {
    fresh({ limits: { biggest: SIZE - 1 } });
    const why = 'film_too_big';
    expect(await w.over(await w.start(copy()))).toMatchObject({ state: 'failed', why });
    expect(site.asked.length).toBe(5);
    site.films.set('/film', { bytes: mp4, noRanges: true, noLength: true });
    expect(await w.over(await w.start(copy()))).toMatchObject({ state: 'failed', why });
    nothingLeft();
  });

  it('keeps links out of what it says went wrong', () => {
    const error = new TypeError('fetch failed: https://films.example/a.mp4?key=secret (reset)');
    expect(messageOf(error)).toBe('fetch failed: the link (reset)');
  });

  it('tries for a while when the site is down, and says it’s waiting', async () => {
    site.films.set('/film', { bytes: mp4, behave: (_, n) => (n <= 4 ? { status: 503 } : {}) });
    const job = await w.start(copy());
    expect((await w.over(job)).state).toBe('done');
    expect(w.told.get(job)).toContain('waiting');
    expect(kept()).toBe(sum(mp4));
  });

  it('goes on when the bucket has a bad moment', async () => {
    const job = await w.start(copy());
    await until(() => w.bucket.files.size > 2);
    w.bucket.failing = 3;
    expect((await w.over(job)).state).toBe('done');
    expect(kept()).toBe(sum(mp4));
  });
});

describe('a link that opens once', () => {
  it('is copied over the connection that’s open, however long that takes [Q-180, Q-188]', async () => {
    // At this pace it takes 25 minutes, and a job is woken every 4.
    fresh({ times: 20_000 });
    site.films.set('/film', {
      bytes: mp4,
      noRanges: true,
      behave: (_, n) => (n === 1 ? { bytesPerMs: SIZE / 75 } : { status: 410 }),
    });
    const url = site.url('/film');
    const answer = await siteOf({ kind: 'link', url }, { fetch: fetch as never, anywhere: true }).ask(
      0,
      null,
      new AbortController().signal,
    );
    const began = w.clock.now();
    const job = await w.start(copy(), { held: { url, answer, taker: new Taker(answer.body, 1e6) } });
    expect((await w.over(job)).state).toBe('done');
    expect(w.clock.now() - began).toBeGreaterThan(15 * 60_000);
    expect(kept()).toBe(sum(mp4));
    expect(site.asked.length).toBe(1);
  });
});

describe('restarts', () => {
  it.each([
    ['as it came', '/film'],
    ['made into an MP4', '/other'],
  ])(
    'lose nothing, whenever they happen: a film %s',
    async (_, path) => {
      const setUp = path === '/other' ? isMkv : {};
      await w.over(await w.start(copy(path), setUp));
      const want = kept();
      const writes = sure(w.places.get('job1')).writes;
      expect(writes).toBeGreaterThan(15);
      await Promise.all(
        Array.from({ length: writes }, async (_x, i) => {
          const one = world();
          const when = `restart after write ${i + 1}`;
          one.restartAt = (_job, n) => n === i + 1;
          // The page that asked may never hear back; the job is there all the same.
          void one.start(copy(path), setUp);
          await until(() => one.notes.has('job1'));
          expect((await one.over('job1')).state, when).toBe('done');
          await settled(one, 'job1');
          expect(sum(one.bucket.whole(sure(sure(one.films.get('film')).file))), when).toBe(want);
          nothingLeft(one);
          expect(one.reports).toEqual([]);
          one.stop();
        }),
      );
    },
    20_000,
  );

  it('get only what wasn’t here yet', async () => {
    w.restartAt = (_job, n) => n === 12;
    await w.over(await w.start(copy()));
    const got = site.asked.reduce((n, a) => n + (a.to === null ? 1 : Math.ceil((a.to - a.from + 1) / CHUNK)), 0);
    expect(got).toBeLessThan(12 + 4 + 7); // the parts that were on their way come again
    expect(kept()).toBe(sum(mp4));
  });
});

describe('calling it off', () => {
  it('leaves nothing, whenever that happens, and never says it’s done', async () => {
    await w.over(await w.start(copy('/other'), isMkv));
    const writes = sure(w.places.get('job1')).writes;
    await Promise.all(
      Array.from({ length: writes - 2 }, async (_x, i) => {
        const one = world();
        const when = `called off after write ${i + 2}`;
        let called = false;
        one.restartAt = (id, n) => {
          if (n >= i + 2 && !called) {
            called = true;
            void sure(one.places.get(id)).runner.cancel();
          }
          return false;
        };
        await one.start(copy('/other'), isMkv);
        const { state } = await one.over('job1');
        await settled(one, 'job1');
        const film = sure(one.films.get('film'));
        if (state === 'cancelled') {
          // A film that could be watched already stays; before that there's nothing.
          if (!film.file) expect(one.bucket.rows(), when).toEqual([]);
          expect(sure(one.told.get('job1')).at(-1), when).toBe('cancelled');
        } else expect(film.state, when).toBe('ready');
        nothingLeft(one);
        one.stop();
      }),
    );
  }, 20_000);

  it('answers at once while the site is silent', async () => {
    site.films.set('/film', { bytes: mp4, behave: () => ({ silentAfter: 0 }) });
    const job = await w.start(copy());
    await until(() => site.asked.length > 0);
    const began = performance.now();
    expect(await sure(w.places.get(job)).runner.cancel()).toBe(true);
    expect(performance.now() - began).toBeLessThan(50);
    expect((await w.over(job)).state).toBe('cancelled');
    expect(await sure(w.places.get(job)).runner.cancel()).toBe(false);
  });

  it('comes too late for a film that’s done', async () => {
    const job = await w.start(copy());
    await w.over(job);
    expect(await sure(w.places.get(job)).runner.cancel()).toBe(false);
    expect(film().state).toBe('ready');
  });

  it('gives its place to the next in line', async () => {
    w.atOnce = 1;
    site.films.set('/slow', { bytes: mp4, behave: () => ({ silentAfter: 0 }) });
    const slow = await w.start(copy('/slow'));
    await until(() => sure(w.notes.get(slow)).state === 'running');
    const next = await w.start(copy('/other'), { film: 'b', ...isMkv });
    await new Promise((r) => {
      setTimeout(r, 60);
    });
    expect(sure(w.notes.get(next)).state).toBe('queued');
    await sure(w.places.get(slow)).runner.cancel();
    expect((await w.over(next)).state).toBe('done');
  });

  it('for good, when the film is deleted: everything it had goes too', async () => {
    const job = await w.start(copy());
    await until(() => w.bucket.files.size > 3);
    w.films.delete('film');
    await sure(w.places.get(job)).runner.drop();
    expect(w.bucket.files.size).toBe(0);
    expect(sure(w.places.get(job)).store.kept.size).toBe(0);
  });
});

describe('a converter with problems', () => {
  it('starts the task again when it dies, a few times', async () => {
    const job = await w.start(copy('/other'), {
      setUp: (box) => {
        box.look = mkvLook;
        box.behave = (task, n) => (task.do === 'film' && n <= 3 ? 'dies' : undefined);
      },
    });
    expect((await w.over(job)).state).toBe('done');
    expect(kept()).toBe(sum(asMp4(mkv)));
    nothingLeft();
  });

  it('is started over when it gets nowhere', async () => {
    const job = await w.start(copy('/other'), {
      setUp: (box) => {
        box.look = mkvLook;
        box.behave = (task, n) => (task.do === 'film' && n === 1 ? 'gets stuck' : undefined);
      },
    });
    expect((await w.over(job)).state).toBe('done');
    expect(sure(w.places.get(job)).box.starts.length).toBe(2);
    nothingLeft();
  });

  it('that never works leaves the film as it came, for devices that play it', async () => {
    const job = await w.start(copy('/other'), {
      setUp: (box) => {
        box.look = mkvLook;
        box.behave = (task) => (task.do === 'film' ? 'dies' : undefined);
      },
    });
    expect((await w.over(job)).state).toBe('done');
    expect(film()).toMatchObject({ state: 'ready', type: 'video/x-matroska', note: 'converter_down' });
    expect(kept()).toBe(sum(mkv));
    nothingLeft();
  });

  it('stops the converter in the middle of its work when the month’s time is used up', async () => {
    const job = await w.start(copy('/other'), {
      setUp: (box) => {
        box.look = mkvLook;
        box.behave = (t) => {
          if (t.do !== 'film') return undefined;
          w.budget = 90; // seconds: less than it would need, had it not stopped getting anywhere
          return 'gets stuck';
        };
      },
    });
    await w.over(job);
    expect(film()).toMatchObject({ state: 'ready', type: 'video/x-matroska', note: 'budget_spent' });
    expect(w.budget).toBeGreaterThan(-60);
    await settled(w, job);
    expect(sure(w.places.get(job)).box.isUp).toBe(false);
    // The next film isn't even looked at.
    const next = await w.start(copy(), { film: 'b' });
    await w.over(next);
    expect(film('b')).toMatchObject({ state: 'ready', note: 'budget_spent' });
    expect(sure(w.places.get(next)).box.starts).toEqual([]);
  });

  it('nobody hears about a poster that couldn’t be made', async () => {
    const job = await w.start(copy(), {
      setUp: (box) => {
        box.behave = (task) => (task.do === 'poster' ? 'dies' : undefined);
      },
    });
    expect(await w.over(job)).toMatchObject({ state: 'done', why: null });
    nothingLeft();
  });

  it('says so when there’s no picture in it', async () => {
    const job = await w.start(copy(), {
      setUp: (box) => {
        box.look = aLook({ picture: null });
      },
    });
    expect(await w.over(job)).toMatchObject({ state: 'failed', why: 'no_picture' });
    nothingLeft();
  });
});
