import { env } from 'cloudflare:workers';
import type { File } from '@sang/film-jobs';
import { aLook } from '@sang/film-jobs/testing';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { eraseLeft, REPLACED_MS } from '../src/kept/space.ts';
import { pathOf, reset, Visitor } from './helpers.ts';
import { filmOf, Internet } from './internet.ts';
import { add, files, keep, MB, rows, settled, withConverter } from './keeping.ts';

// Films of the Sang before this one: a single object each, of which little more is known than how long it is.

const { films, storage } = routes;
const LINK = 'https://films.example/harbour.mp4';
const SIZE = 9 * MB;
const film = filmOf(SIZE, 3);

let ann: Visitor;
let boss: Visitor;
beforeEach(async () => {
  new Internet().zips.set(LINK, filmOf(MB, 5));
  withConverter((box) => {
    box.look = aLook({ seconds: 60 });
  });
  [ann, boss] = await Promise.all([new Visitor().signIn('ann'), new Visitor().signIn('boss', 'admin')]);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

/** A film of Ann's, kept as the Sang before did. */
async function fromBefore() {
  const key = await add(ann, LINK, { visibility: 'public' });
  await keep(ann, key);
  await settled();
  const [{ id } = expect.unreachable()] = await rows<{ id: string }>('SELECT id FROM kept');
  await env.FILMS?.delete(await files());
  const base = `films/${id}/film-2.mp4`;
  await env.FILMS?.put(base, film);
  const file: File = { base, size: SIZE, head: SIZE, chunk: SIZE, one: true };
  await env.DB.prepare(`UPDATE kept SET file = ?, bytes = ?, version = 'before', type = 'video/mp4', seconds = 60, height = NULL,
    audio = NULL, chapters = NULL, captions = NULL, poster = NULL, print = NULL, half = NULL`)
    .bind(JSON.stringify(file), SIZE)
    .run();
  return { key, id, base };
}
const get = async (url: string, headers: Record<string, string> = {}) => {
  const answer = await new Visitor().fetch('GET', pathOf(url), undefined, headers);
  return { status: answer.status, bytes: new Uint8Array(await answer.arrayBuffer()) };
};
const isSame = (one: Uint8Array, other: Uint8Array) =>
  one.length === other.length && one.every((byte, i) => byte === other[i]);

it('plays, any part of it', async () => {
  const { key } = await fromBefore();
  const opened = await ann.call(films.open, { key });
  expect(opened).toMatchObject({ kind: 'file', mime: 'video/mp4', size: SIZE, length: 60, captions: [], chapters: [] });
  const all = await get(opened.url);
  expect([all.status, isSame(all.bytes, film)]).toEqual([200, true]);
  const from = 8 * MB - 5;
  const some = await get(opened.url, { range: `bytes=${from}-${from + 99}` });
  expect([some.status, isSame(some.bytes, film.subarray(from, from + 100))]).toEqual([206, true]);
});

it('is no stray file to the clean-up, and is erased with its film', async () => {
  const { id, base } = await fromBefore();
  await env.FILMS?.put('films/nobody/film-1.mp4', new Uint8Array(1000));
  // The bucket's own clock can't be moved, so this one's is.
  vi.setSystemTime(Date.now() + 11 * 60_000);
  const { groups, ids } = await boss.call(storage.clearing, {});
  expect(groups).toEqual([{ why: 'files', count: 1, bytes: 1000 }]);
  await boss.call(storage.clear, { ids });
  expect(await files()).toEqual([base]);
  await boss.call(storage.remove, { id });
  expect(await files()).toEqual([]);
});

it('can be made smaller, and goes a little after the small one is there', async () => {
  const { key, id, base } = await fromBefore();
  const look = await boss.call(storage.look, {});
  expect(look.films).toMatchObject([{ id, bytes: SIZE, canShrink: true }]);
  const { bytes, ways } = await boss.call(storage.ways, { id });
  expect([bytes, ways.length]).toEqual([SIZE, 4]);

  await boss.call(storage.shrink, { id, to: { height: 720, everywhere: false }, both: false });
  await settled();
  const small = await ann.call(films.open, { key });
  expect(small.size).toBeLessThan(SIZE);
  expect(await rows('SELECT name, bytes FROM leaving')).toEqual([{ name: base, bytes: SIZE }]);
  expect(await files()).toContain(base);
  vi.setSystemTime(Date.now() + REPLACED_MS + 1000);
  await eraseLeft(env);
  expect(await files()).not.toContain(base);
  expect((await get(small.url)).bytes.length).toBe(small.size);
});
