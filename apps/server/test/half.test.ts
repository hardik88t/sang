import { LIMITS } from '@sang/film-jobs';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { eventually, reset, Visitor } from './helpers.ts';
import { filmOf, Internet, zipOf } from './internet.ts';
import { add, files, keep, MB, putOn, rows, until, withConverter } from './keeping.ts';

// A film whose link stops partway: `docs/kept-films.md`. The stand-in for the converter says how long what came plays.

const { films, kept, library } = routes;
const LINK = 'https://films.example/harbour.mp4';
const NEW = 'https://more.example/again.mp4';
/** Smaller than in real life, so there is little to carry and compare. */
const CHUNK = MB;
const REAL = LIMITS.chunk;
const film = filmOf(2.5 * CHUNK);
const HALF = { pct: 80, until: 1920 };

let net: Internet;
let ann: Visitor;
let ben: Visitor;
beforeEach(async () => {
  LIMITS.chunk = CHUNK;
  net = new Internet();
  net.zips.set(LINK, film);
  withConverter((box) => {
    box.fullSize = film.length;
  });
  ann = await new Visitor().signIn('ann');
  ben = await new Visitor().signIn('ben');
});
afterEach(async () => {
  LIMITS.chunk = REAL;
  vi.restoreAllMocks();
  await reset();
});

/** Not `toEqual`, which takes seconds to say what differs in this much. */
const isSame = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** The link stops after two parts of three. */
async function half(link = LINK, found?: string) {
  const key = found ?? (await add(ann, link));
  net.stops.set(link, 2 * CHUNK);
  await ann.call(kept.keep, { key });
  await until(ann, key, 'part');
  await over();
  return key;
}
const over = () =>
  eventually(async () => !(await rows('SELECT id FROM film_jobs WHERE ended_at IS NULL')).length, 'no work');
/** What a player gets, which asks without a cookie. */
const watch = async (url: string) => (await new Visitor().fetch('GET', new URL(url).pathname)).bytes();
const open = (who: Visitor, key: string, more: object = {}) => who.call(films.open, { key, ...more });

it('leaves what came of it, which plays once the link doesn’t [Q-173]', async () => {
  const key = await half();
  expect(await ann.call(kept.get, { key })).toMatchObject({
    state: 'part',
    why: 'The link doesn’t open any more',
    half: HALF,
    mine: true,
    work: null,
  });
  // As long as the link plays, all of the film does.
  expect((await open(ann, key)).url).toBe(LINK);

  net.zips.delete(LINK);
  const opened = await open(ann, key, { again: true });
  expect(opened).toMatchObject({ mime: 'video/mp4', length: HALF.until });
  expect((await watch(opened.url)).length).toBeGreaterThan(2 * CHUNK);
  // That it plays now doesn't mean its link does.
  await ann.call(films.progress, { key, at: 30, length: HALF.until });
  // Its address is signed anew every second, so it's known by its version.
  const later = await open(ann, key);
  expect([later.version, later.length]).toEqual([opened.version, HALF.until]);
  expect(later.url).not.toBe(LINK);
});

it('moves a room to what came, when the link gives up there', async () => {
  const key = await half();
  const room = await ann.room();
  const seat = await ann.enter(room.id);
  const on = await putOn(room.id, seat, key);
  net.zips.delete(LINK);
  const next = seat.wait('pb.film', (m) => m.film?.key === key && m.film.version !== on?.version);
  const { version } = await open(ann, key, { again: true, room: room.id });
  expect((await next).film?.version).toBe(version);
});

it('is finished by a new link to the same film, whoever has it, which brings only the rest [Q-173]', async () => {
  const key = await half();
  net.zips.delete(LINK);
  net.zips.set(NEW, film);
  const other = await add(ben, NEW);
  net.parts.length = 0;
  await ben.call(kept.keep, { key: other });
  // His own link plays in full meanwhile.
  expect((await open(ben, other)).url).toBe(NEW);
  await until(ben, other, 'ready');
  // Where the two meet is compared, before anything is taken from it.
  expect(net.parts.every(({ from }) => from >= 2 * CHUNK - 64 * 1024)).toBe(true);
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'ready', why: null, half: null });
  expect(isSame(await watch((await open(ann, key)).url), film)).toBe(true);
  await over();
  expect(await rows('SELECT id FROM kept')).toHaveLength(1);
});

it('goes on with its own link when that works again', async () => {
  const key = await half();
  net.stops.clear();
  await keep(ann, key);
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'ready', half: null });
});

it('does the same with a film in a zip', async () => {
  const link = 'https://films.example/films.zip';
  net.zips.set(link, await zipOf([{ name: 'harbour.mp4', bytes: film }]));
  const { playlists } = await ann.call(library.add, { links: [link] });
  const { videos } = await ann.call(library.videos, { in: (playlists[0]?.id ?? '') as 'mine' });
  const key = await half(link, videos[0]?.key);
  net.stops.clear();
  await keep(ann, key);
  expect(isSame(await watch((await open(ann, key)).url), film)).toBe(true);
});

it('stays when getting the rest is called off, and goes when it’s deleted', async () => {
  const key = await half();
  net.stops.clear();
  net.silent.add(LINK);
  await ann.call(kept.keep, { key });
  await until(ann, key, 'part');
  expect((await ann.call(kept.get, { key })).work).not.toBeNull();
  await ann.call(kept.remove, { key });
  await over();
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'part', half: HALF, work: null });
  await ann.call(kept.remove, { key });
  expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'none' });
  await eventually(async () => !(await files()).length, 'an empty bucket');
});
