// What a linter doesn't know: how long a file may be, and what may never be committed here.
import fs from 'node:fs';
import path from 'node:path';
import { givesAway, neverHere } from './privacy.ts';
import { files, ROOT } from './repository.ts';

const MOST_LINES = 400;

const all = files();
const wrong = all.flatMap((file) => {
  if (neverHere(file)) return [`${file}: this kind of file doesn't belong in a public repository`];
  const bytes = fs.readFileSync(path.join(ROOT, file));
  if (bytes.subarray(0, 8000).includes(0) || file === 'pnpm-lock.yaml') return [];
  const text = bytes.toString('utf8');
  const lines = text.split('\n').length;
  return [
    ...(/\.(ts|tsx|css|kt)$/.test(file) && lines > MOST_LINES
      ? [`${file}: ${lines} lines, at most ${MOST_LINES}. Split it by what it does`]
      : []),
    ...givesAway(text).map(({ line, what }) => `${file}:${line}: looks like ${what}`),
  ];
});
for (const line of wrong) console.error(line);
console.info(`${all.length} files looked at`);
process.exitCode = wrong.length > 0 ? 1 : 0;
