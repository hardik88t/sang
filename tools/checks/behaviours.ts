// What Sang promised before the rebuild, and which tests hold it now.
//
// docs/behaviours.json has one line for each. A test says which it holds in its name:
//
//   test('a late joiner lands on the room’s second [Q-512]', …)
//
// `node tools/checks/behaviours.ts` lists what is held, by area. `--all` also fails while something
// is missing, and `--area library` prints that area's missing ones.
import fs from 'node:fs';
import path from 'node:path';
import { files, ROOT, report } from './repository.ts';

export interface Behaviour {
  id: string;
  area: string;
  does: string;
  /** Why the new Sang doesn't do it. */
  dropped?: string;
}

const TEST = /\.(test|spec)\.tsx?$|Test\.kt$/;
const IDS = /\[((?:[A-Z]+-\d+)(?:,\s*[A-Z]+-\d+)*)\]/g;

/** The ids named in a test file's text. */
export const idsIn = (text: string): string[] =>
  [...text.matchAll(IDS)].flatMap(([, ids]) => (ids ?? '').split(/,\s*/));

/** What is wrong with the list and the tests together, whatever is still missing. */
export function mistakes(behaviours: Behaviour[], held: Set<string>): string[] {
  const known = new Map(behaviours.map((one) => [one.id, one]));
  return [...held]
    .filter((id) => id.startsWith('Q-'))
    .flatMap((id) => {
      const one = known.get(id);
      if (!one) return [`A test names ${id}, which is not in docs/behaviours.json`];
      return one.dropped ? [`A test names ${id}, which docs/behaviours.json says is dropped`] : [];
    });
}

if (import.meta.main) {
  const behaviours: Behaviour[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/behaviours.json'), 'utf8'));
  const held = new Set(
    files()
      .filter((file) => TEST.test(file) && !file.startsWith('tools/'))
      .flatMap((file) => idsIn(fs.readFileSync(path.join(ROOT, file), 'utf8'))),
  );
  const wanted = behaviours.filter((one) => !one.dropped);
  const missing = wanted.filter((one) => !held.has(one.id));
  const areaAt = process.argv.indexOf('--area');
  if (areaAt > 0) {
    for (const one of missing.filter(({ area }) => area === process.argv[areaAt + 1]))
      console.info(`${one.id}  ${one.does}`);
  } else {
    const areas = [...new Set(wanted.map(({ area }) => area))].sort();
    const count = (list: Behaviour[], area: string) => list.filter((one) => one.area === area).length;
    report([
      `**Behaviours of the old Sang held by a test: ${wanted.length - missing.length} of ${wanted.length}**`,
      '',
      '| Area | Held | Missing |',
      '| --- | --- | --- |',
      ...areas.map((area) => `| ${area} | ${count(wanted, area) - count(missing, area)} | ${count(missing, area)} |`),
    ]);
  }
  const wrong = mistakes(behaviours, held);
  if (process.argv.includes('--all')) wrong.push(...missing.map((one) => `No test holds ${one.id}: ${one.does}`));
  for (const line of wrong) console.error(line);
  process.exitCode = wrong.length > 0 ? 1 : 0;
}
