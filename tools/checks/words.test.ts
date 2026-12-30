import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { heard, page } from '../../packages/words/src/gu/index.ts';
import { files, ROOT } from './repository.ts';

// TypeScript refuses a text without Gujarati. This is the other way round: Gujarati whose text is gone.
const source = files()
  .filter((file) => /^(apps|packages)\/[^/]+\/src\/.*\.tsx?$/.test(file) && !file.includes('/words/src/gu/'))
  .filter((file) => !file.endsWith('.test.ts'))
  .map((file) => fs.readFileSync(path.join(ROOT, file), 'utf8'))
  .join('\n');

test('every text in the lists is said somewhere', () => {
  const said = (text: string) => source.includes(`'${text}'`) || source.includes(`"${text}"`);
  // More than one of a thing: `count(n, 'film')` says "films".
  expect(Object.keys(page).filter((text) => !said(text) && !(text.endsWith('s') && said(text.slice(0, -1))))).toEqual(
    [],
  );
});

test('every sentence of the server and the rooms is said somewhere', () => {
  // Some are put together (`The owner can’t be ${…}`), so a third of the words in a row will do.
  const said = (text: string) => {
    const words = text
      .replace(/[{][^}]+[}]/g, '')
      .split(/\s+/)
      .filter(Boolean);
    const enough = Math.ceil(words.length / 3);
    return words.some((_, n) => n + enough <= words.length && source.includes(words.slice(n, n + enough).join(' ')));
  };
  expect(Object.keys(heard).filter((text) => !said(text))).toEqual([]);
});
