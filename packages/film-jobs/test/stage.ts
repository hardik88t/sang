// What the tests of copying a film share: a site with two films, and a Sang that's new for each test.

import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { sure } from '../src/sure.ts';
import { aLook, audio, CHUNK, type Converter, filmBytes } from './box.ts';
import { bytesOf, type FilmSite, filmSite, sum, until } from './kit.ts';
import { type World, world } from './world.ts';

export const SIZE = 11 * CHUNK + 1234;
export const mp4 = filmBytes('mp4', bytesOf(SIZE, 3));
export const mkv = filmBytes('mkv', bytesOf(SIZE, 5));
export const asMp4 = (bytes: Uint8Array) => {
  const out = new Uint8Array(bytes.length + 4);
  out.set(new TextEncoder().encode('MP4:'));
  out.set(bytes, 4);
  return out;
};
export const mkvLook = aLook({ container: 'matroska,webm', audio: [audio('ac3', 6)] });

export let site: FilmSite;
export let w: World;
beforeAll(async () => {
  site = await filmSite();
});
afterAll(() => site.stop());
beforeEach(async () => {
  await new Promise((r) => {
    setTimeout(r, 20);
  });
  site.reset();
  site.films.set('/film', { bytes: mp4 });
  site.films.set('/other', { bytes: mkv });
  w = world();
});
afterEach(() => {
  w.stop();
  expect(w.reports).toEqual([]);
});

/** This test's Sang is another one. */
export const fresh = (options: Parameters<typeof world>[0]) => {
  w.stop();
  w = world(options);
};

export const copy = (path = '/film', more = {}) => ({
  kind: 'copy' as const,
  source: { kind: 'link' as const, url: site.url(path) },
  ...more,
});
export const film = (id = 'film') => sure(w.films.get(id));
export const kept = (id = 'film') => sum(w.bucket.whole(sure(film(id).file)));
export const isMkv = {
  setUp: (box: Converter) => {
    box.look = mkvLook;
    box.fullSize = SIZE;
  },
};
/** Nothing is in the bucket but what the films are made of. */
export const nothingLeft = (which = w) => {
  const used = [...which.films.values()]
    .flatMap((f) => [
      f.file?.base,
      f.poster,
      f.half?.file.base,
      f.half?.tail?.file.base,
      ...(f.captions ?? []).map((c) => c.key),
    ])
    .filter(Boolean)
    .sort();
  expect(which.bucket.rows()).toEqual([...new Set(used)]);
};
export const settled = (which: World, job: string) =>
  until(() => {
    const kept = sure(which.places.get(job)).store.kept.get('job');
    return !kept || (JSON.parse(kept) as { settled: boolean }).settled;
  });
