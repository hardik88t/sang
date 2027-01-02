// What someone keeps in their account for all their devices: their emojis, and the places they marked in films.
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reset, Visitor } from './helpers.ts';
import { filmOf, Internet } from './internet.ts';
import { add } from './keeping.ts';

const { auth, films } = routes;
let ann: Visitor;
let ben: Visitor;
beforeEach(async () => {
  [ann, ben] = await Promise.all([new Visitor().signIn('ann'), new Visitor().signIn('ben')]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const emojis = async (who: Visitor) => (await who.call(auth.me, {})).account?.emojis;

it('keeps someone’s emojis, and nobody else’s', async () => {
  expect(await emojis(ann)).toBeNull();
  const { at } = await ann.call(auth.keepEmojis, { on: ['🔥', '😂'], list: ['😂', '😂', 'hi', '👏', '🔥'], had: 3 });
  // In the order of the list, each once, and no words.
  expect(await emojis(ann)).toEqual({ on: ['😂', '🔥'], list: ['😂', '👏', '🔥'], had: 3, at });
  expect(await emojis(ben)).toBeNull();
  expect(await ann.no(auth.keepEmojis, { on: ['👏'], list: ['😂'], had: 3 })).toMatchObject({ status: 400 });
  expect((await emojis(ann))?.on).toEqual(['😂', '🔥']);
});

it('keeps the places someone marked in a film, which nobody else sees', async () => {
  const net = new Internet();
  const link = 'https://films.example/harbour.mp4';
  net.zips.set(link, filmOf(2_000));
  const key = await add(ann, link);
  await add(ben, link);
  const mark = (who: Visitor, at: number, on = true) => who.call(films.mark, { key, at, on });
  await mark(ann, 90.7);
  await mark(ann, 90);
  expect(await mark(ann, 12)).toEqual({ marks: [12, 90] });
  expect(await ben.call(films.marks, { key })).toEqual({ marks: [] });
  await mark(ben, 90);
  expect(await mark(ben, 90, false)).toEqual({ marks: [] });
  expect(await ann.call(films.marks, { key })).toEqual({ marks: [12, 90] });
  expect(await ann.no(films.mark, { key: `${key}x`, at: 5, on: true })).toMatchObject({ status: 404 });
  expect(await mark(ann, 12, false)).toEqual({ marks: [90] });
});
