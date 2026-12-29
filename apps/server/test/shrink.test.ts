import { LIMITS } from '@sang/film-jobs';
import { aLook, audio, type Converter } from '@sang/film-jobs/testing';
import { routes, type Smaller } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HOURS } from '../src/kept/hours.ts';
import { eventually, reset, Visitor } from './helpers.ts';
import { filmOf, Internet } from './internet.ts';
import { add, files, keep, MB, putOn, rows, until, withConverter } from './keeping.ts';

const { films, library, storage } = routes;
const SIZE = 3 * MB;
const LINK = 'https://films.example/harbour.mp4';
const MONTH = HOURS.month;
const PIECE = LIMITS.pieceSeconds;
const PUBLIC = { visibility: 'public' };
const SMALL: Smaller = { height: 720, everywhere: false };

let net: Internet;
let ann: Visitor;
let boss: Visitor;
let boxes: Converter[];
let look = aLook({ seconds: 60, audio: [audio('aac'), audio('aac', 2, 1)] });
beforeEach(async () => {
  net = new Internet();
  net.zips.set(LINK, filmOf(SIZE, 3));
  look = aLook({ seconds: 60, audio: [audio('aac'), audio('aac', 2, 1)] });
  boxes = withConverter((box) => {
    box.look = look;
  });
  [ann, boss] = await Promise.all([new Visitor().signIn('ann'), new Visitor().signIn('boss', 'admin')]);
});
afterEach(async () => {
  HOURS.month = MONTH;
  LIMITS.pieceSeconds = PIECE;
  vi.restoreAllMocks();
  await reset();
});

const isQuiet = () =>
  eventually(async () => !(await rows('SELECT id FROM film_jobs WHERE ended_at IS NULL')).length, 'no work');
/** A finished film of Ann's. */
async function finished(more: object = PUBLIC) {
  const key = await add(ann, LINK, more);
  await keep(ann, key);
  await isQuiet();
  const { id } = (await boss.call(storage.look, {})).films[0] ?? expect.unreachable();
  return { key, id };
}
const stored = async (id: string) =>
  (await boss.call(storage.look, {})).films.find((film) => film.id === id) ?? expect.unreachable();
const bytesAt = async (url: string) => {
  const answer = await new Visitor().fetch('GET', new URL(url).pathname);
  return { status: answer.status, size: (await answer.arrayBuffer()).byteLength };
};
/** A converter that gets stuck at the first piece of a film. */
const stuck = () =>
  withConverter((box) => {
    box.look = look;
    box.behave = (task) => (task.do === 'piece' ? 'gets stuck' : undefined);
  });
const cut = (all: Converter[]) =>
  eventually(async () => all.some(({ done }) => done.some((task) => task.do === 'cuts')), 'the cuts');

it('puts a smaller film in the place of the large one, which plays meanwhile [Q-168]', async () => {
  const { key, id } = await finished();
  const before = await ann.call(films.open, { key });
  expect(await stored(id)).toMatchObject({ canShrink: true, work: null });
  await boss.call(storage.shrink, { id, to: SMALL, both: false });
  expect(await bytesAt(before.url)).toEqual({ status: 200, size: SIZE });
  await isQuiet();

  const after = await ann.call(films.open, { key });
  expect(after.version).not.toBe(before.version);
  expect(after.size).toBeLessThan(SIZE);
  expect(await bytesAt(after.url)).toEqual({ status: 200, size: after.size });
  expect((await bytesAt(before.url)).status).toBe(410);
  // Every language, and only the pieces of the small one were made.
  const done = boxes.flatMap((box) => box.done);
  expect(done.find((task) => task.do === 'sound')).toMatchObject({ tracks: [{ n: 0 }, { n: 1 }] });
  expect(await stored(id)).toMatchObject({ by: 'ann', why: null, canShrink: true });
  // The large one goes a little later, for whoever is in the middle of a part of it.
  const [old] = await rows<{ bytes: number }>('SELECT bytes FROM leaving');
  expect(old?.bytes).toBe(SIZE);
});

it('gives a room that is watching it the small one', async () => {
  const { key, id } = await finished();
  const room = await boss.room();
  const seat = await boss.enter(room.id);
  const on = await putOn(room.id, seat, key);
  await boss.call(storage.shrink, { id, to: SMALL, both: false });
  const next = await seat.wait('pb.film', (m) => m.film?.key === key && m.film.version !== on?.version);
  expect(next.film?.key).toBe(key);
});

it('leaves the film as it was when it’s stopped, or comes to nothing [Q-169]', async () => {
  const { key, id } = await finished();
  const { version } = await ann.call(films.open, { key });
  const isAsItWas = async () => {
    await isQuiet();
    expect(await ann.call(films.open, { key })).toMatchObject({ version, size: SIZE });
    expect((await files()).filter((name) => name.startsWith('work/'))).toEqual([]);
    expect(await rows('SELECT * FROM leaving')).toEqual([]);
  };
  const slow = stuck();
  await boss.call(storage.shrink, { id, to: SMALL, both: false });
  await cut(slow);
  expect(await stored(id)).toMatchObject({ canShrink: false, work: { doing: 'shrink' } });
  expect((await boss.no(storage.shrink, { id, to: SMALL, both: false })).status).toBe(409);
  await boss.call(storage.stopShrink, { id });
  await isAsItWas();
  expect(await stored(id)).toMatchObject({ why: null, canShrink: true, work: null });

  withConverter((box) => {
    box.look = look;
    box.perSecond = 100_000;
  });
  await boss.call(storage.shrink, { id, to: SMALL, both: false });
  await isAsItWas();
  expect((await stored(id)).why).toContain('any smaller');
});

it('makes a second film of it, the admin’s own, and the large one stays [Q-170]', async () => {
  const { key, id } = await finished();
  await boss.call(storage.shrink, { id, to: SMALL, both: true });
  await isQuiet();
  expect(await ann.call(films.open, { key })).toMatchObject({ size: SIZE });

  const { videos } = await boss.call(library.videos, { in: 'mine' });
  const second = videos.find(({ title }) => title.endsWith('(720p)')) ?? expect.unreachable();
  expect(second).toMatchObject({ site: 'sang', visibility: 'private', length: 60 });
  const film = await boss.call(films.open, { key: second.key });
  expect(await bytesAt(film.url)).toEqual({ status: 200, size: film.size });
  expect((await ann.no(films.open, { key: second.key })).status).toBe(404);

  // It has no other place to play from, so it goes with its copy.
  const its = (await boss.call(storage.look, {})).films.find(({ by }) => by === 'boss') ?? expect.unreachable();
  expect(its).toMatchObject({ film: { title: second.title }, keep: 'forever', goesAt: null });
  await boss.call(storage.remove, { id: its.id });
  expect((await boss.call(library.videos, { in: 'mine' })).videos.map((v) => v.key)).not.toContain(second.key);
  expect(await rows("SELECT id FROM videos WHERE kind = 'sang'")).toEqual([]);
  expect(await ann.call(films.open, { key })).toMatchObject({ size: SIZE });
});

it('leaves nothing of a second film that’s stopped on its way', async () => {
  const { id } = await finished();
  const slow = stuck();
  await boss.call(storage.shrink, { id, to: SMALL, both: true });
  await cut(slow);
  const its = (await boss.call(storage.look, {})).films.find((film) => film.id !== id) ?? expect.unreachable();
  // It isn't in their Library yet, and they see what it is.
  expect(its).toMatchObject({ state: 'coming', film: { title: expect.stringContaining('(720p)') } });
  expect((await boss.call(library.videos, { in: 'mine' })).videos).toEqual([]);
  await boss.call(storage.stopShrink, { id: its.id });
  await isQuiet();
  await eventually(async () => (await boss.call(storage.look, {})).total === 1, 'only the large one');
  expect(await rows("SELECT id FROM videos WHERE kind = 'sang'")).toEqual([]);
});

it('leaves nothing of a second film either when the one it’s made of is deleted', async () => {
  const { id } = await finished();
  const slow = stuck();
  await boss.call(storage.shrink, { id, to: SMALL, both: true });
  await cut(slow);
  await boss.call(storage.remove, { id });
  expect(await rows('SELECT id, state, bytes FROM kept')).toEqual([]);
  expect((await boss.call(library.videos, { in: 'mine' })).videos).toEqual([]);
});

it('gives the space back when the month runs out halfway', async () => {
  LIMITS.pieceSeconds = 20;
  const { id } = await finished();
  const space = () => rows('SELECT bytes FROM kept');
  const before = await space();
  withConverter((box) => {
    box.look = look;
    box.perSecond = 30_000; // enough for its first piece to ask for more space
    box.behave = (task) => {
      if (task.do === 'piece' && task.from > 0) HOURS.month = -1;
      return undefined;
    };
  });
  await boss.call(storage.shrink, { id, to: SMALL, both: false });
  await isQuiet();
  expect(await rows("SELECT state, why FROM film_jobs WHERE kind = 'shrink'")).toEqual([
    { state: 'failed', why: 'budget_spent' },
  ]);
  expect(await space()).toEqual(before);
  await eventually(async () => !(await files()).some((name) => name.startsWith('work/')), 'its pieces gone');
});

it('offers what suits the film: lower, as small as it goes or for every device [Q-171]', async () => {
  const { id } = await finished();
  const { ways, both, left } = await boss.call(storage.ways, { id });
  expect(both).toBe(true);
  expect(left).toBeGreaterThan(MONTH * HOURS.share - 60);
  expect(ways.map(({ to }) => to)).toEqual([
    { height: 720, everywhere: false },
    { height: 1080, everywhere: false },
    { height: 480, everywhere: false },
    { height: 720, everywhere: true },
  ]);
  const of = (n: number) => ways[n]?.seconds ?? 0;
  expect(of(2)).toBeLessThan(of(0));
  expect(of(0)).toBeLessThan(of(1));

  await boss.call(storage.shrink, { id, to: { height: 480, everywhere: true }, both: false });
  await isQuiet();
  const pieces = boxes.flatMap(({ done }) => done).filter((task) => task.do === 'piece');
  expect(pieces[0]?.goal).toMatchObject({ height: 480, everywhere: true });
});

it('says no when the month has too little time for it', async () => {
  const { id } = await finished();
  HOURS.month = 60;
  const no = await boss.no(storage.shrink, { id, to: SMALL, both: false });
  expect(no.text).toBe('There isn’t enough time for converting left this month');
  expect(await stored(id)).toMatchObject({ work: null });
});

it('puts nobody’s private film in the admin’s Library, and lets only the admin in', async () => {
  const { key, id } = await finished({});
  expect((await boss.call(storage.ways, { id })).both).toBe(false);
  expect((await boss.no(storage.shrink, { id, to: SMALL, both: true })).status).toBe(403);
  await boss.call(storage.shrink, { id, to: SMALL, both: false });
  await isQuiet();
  expect((await ann.call(films.open, { key })).size).toBeLessThan(SIZE);
  expect(await until(ann, key, 'ready')).toMatchObject({ mine: true });
  for (const [route, more] of [
    [storage.ways, {}],
    [storage.stopShrink, {}],
    [storage.shrink, { to: SMALL, both: false }],
  ] as const)
    expect((await ann.no(route, { id, ...more })).status).toBe(403);
});
