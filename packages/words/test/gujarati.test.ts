import { expect, test } from 'vitest';
import { heard, page } from '../src/gu/index.ts';

const texts = [...Object.entries(page), ...Object.entries(heard)];
const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test('a text has the same holes in both languages', () => {
  expect(texts.filter(([english, gujarati]) => holes(english).join() !== holes(gujarati).join())).toEqual([]);
});

test('Gujarati is written in Gujarati', () => {
  // A letter of Hindi looks right to someone in a hurry, and a phone draws it in another font.
  expect(texts.filter(([, gujarati]) => /[\u0900-\u0963\u0966-\u097f]/.test(gujarati))).toEqual([]);
  expect(texts.filter(([, gujarati]) => /[૦-૯]/.test(gujarati))).toEqual([]);
});

test('the only English left in it is a name, a kind of file or what a button on another site says', () => {
  const names = ['Sang', '{title} · Sang', 'Google Drive', 'YouTube', '{n} ms'];
  const latin = (text: string) => text.replace(/\{\w+\}/g, '').match(/[A-Za-z]+/g) ?? [];
  const left = texts.filter(
    ([english, gujarati]) =>
      !(/[\u0a80-\u0aff]/.test(gujarati) || names.includes(gujarati)) ||
      // "iPhones" is iPhone in Gujarati.
      latin(gujarati).some((word) => !english.includes(word)),
  );
  expect(left).toEqual([]);
});
