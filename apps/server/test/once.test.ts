import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HOLD } from '../src/kept/hold.ts';
import { eventually, reset, Visitor } from './helpers.ts';
import { filmOf, Internet, Once } from './internet.ts';
import { keep, MB, until } from './keeping.ts';

// Links that open only once: `src/kept/hold.ts`.

const { films, kept, library } = routes;
const LINK = 'https://films.example/token/harbour.mp4';
const film = filmOf(20 * MB);
const USUAL = { ...HOLD };

let net: Internet;
let once: Once;
let ann: Visitor;
beforeEach(async () => {
  net = new Internet();
  once = new Once(film);
  net.once.set(LINK, once);
  ann = await new Visitor().signIn('ann');
});
afterEach(async () => {
  Object.assign(HOLD, USUAL);
  vi.restoreAllMocks();
  await reset();
});

it('stays open for a while, and a copy comes from that one opening [Q-180, Q-181]', async () => {
  Object.assign(HOLD, { everyMs: 20 });
  const { videos, held } = await ann.call(library.add, { links: [LINK] });
  const key = videos[0]?.key ?? '';
  expect(held).toBe(key);
  // A little is read now and then, or the site would hang up.
  await eventually(() => once.sent > 2 * HOLD.bytes, 'something read');
  // Whoever plays it finds it used up, and that doesn't close it here.
  expect((await ann.no(films.open, { key, again: true })).text).toMatch(/Nothing is at that link/);

  expect(await keep(ann, key)).toMatchObject({ state: 'ready', bytes: film.length });
  expect(once.asked).toBe(2);
  const { url } = await ann.call(films.open, { key });
  const bytes = await (await new Visitor().fetch('GET', new URL(url).pathname)).bytes();
  expect(bytes.length === film.length && bytes.every((byte, i) => byte === film[i])).toBe(true);
});

it('is let go when nobody asks for a copy, and most of it was never read [Q-182]', async () => {
  Object.assign(HOLD, { ms: 100, everyMs: 20 });
  const { videos } = await ann.call(library.add, { links: [LINK] });
  await eventually(() => once.isShut, 'it to be let go');
  expect(once.sent).toBeLessThan(film.length / 2);
  const key = videos[0]?.key ?? '';
  await ann.call(kept.keep, { key });
  expect(await until(ann, key, 'failed')).toMatchObject({ why: 'The link doesn’t open any more' });
});

it('is only done for a site that sends films in one go, and for a link that comes alone', async () => {
  const parts = 'https://films.example/parts.mp4';
  net.zips.set(parts, film);
  expect((await ann.call(library.add, { links: [parts] })).held).toBeNull();
  expect((await ann.call(library.add, { links: [parts, LINK] })).held).toBeNull();
  await eventually(() => once.isShut, 'it to be let go');
});

it('isn’t done for a site that sends parts, and only this once sent the whole film', async () => {
  const moody = 'https://films.example/moody.mp4';
  net.zips.set(moody, film);
  net.moods.set(moody, 2);
  expect((await ann.call(library.add, { links: [moody] })).held).toBeNull();
});
