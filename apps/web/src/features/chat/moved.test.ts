import type { ShownLine } from '@sang/moments/web';
import { expect, test } from 'vitest';
import { comingsAndGoings } from './moved.ts';

let id = 0;
const moved = (name: string, isIn: boolean): ShownLine => ({
  id: String(++id),
  at: 0,
  text: `${name} ${isIn ? 'joined' : 'left'}`,
  moved: { name, in: isIn },
});
const said = (text: string): ShownLine => ({ id: String(++id), at: 0, text, from: { account: 'a', name: 'asha' } });
const texts = (...lines: ShownLine[]) => comingsAndGoings(lines).map((line) => line.text);

test('people who come one after the other are one line', () => {
  expect(texts(moved('mira', true))).toEqual(['mira joined']);
  expect(texts(moved('mira', true), moved('leo', true))).toEqual(['mira and leo joined']);
  expect(texts(moved('mira', true), moved('leo', true), moved('noor', true))).toEqual(['mira and 2 others joined']);
});

test('a message between them parts them', () => {
  expect(texts(moved('mira', true), said('hello'), moved('leo', true))).toEqual(['mira joined', 'hello', 'leo joined']);
});

test('someone who comes and goes is there once, by the last thing they did', () => {
  const back = [moved('leo', true), moved('leo', false), moved('leo', true)];
  expect(texts(...back)).toEqual(['leo joined']);
  expect(texts(moved('mira', true), moved('noor', true), moved('leo', false), moved('noor', false))).toEqual([
    'mira joined · noor and leo left',
  ]);
});

test('the line keeps its place while it grows', () => {
  const [first, second] = [moved('mira', true), moved('leo', true)];
  expect(comingsAndGoings([first, second])[0]?.id).toBe(first.id);
  const line = said('hi');
  expect(comingsAndGoings([line])[0]).toBe(line);
});
