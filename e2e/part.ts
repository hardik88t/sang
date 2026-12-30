// One part of the browser tests: `node e2e/part.ts phone 2/7` is the second of seven, on a phone's screen.
//
// Playwright's own --shard cuts the list into pieces by count, and one part then takes twice as long as another. Here the
// tests are dealt out by how long they took (times.json), so that all parts are over at the same time.
//
// `node e2e/part.ts times <run>` writes times.json anew, from the logs of a run on GitHub. Nothing breaks when it's old:
// the parts only end further apart. .github/took.sh shows when that happens.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deal, nameOf, type Times, timesIn } from './kit/deal.ts';

const here = import.meta.dirname;
const file = path.join(here, 'times.json');
const playwright = ['exec', 'playwright', 'test'];

function run(screen: string, part: string): number {
  const [nth, parts] = part.split('/').map(Number);
  if (!nth || !parts || nth > parts) throw new Error('Say which part: node e2e/part.ts phone 2/7');
  const list = execFileSync('pnpm', [...playwright, '--project', screen, '--list'], { cwd: here, encoding: 'utf8' });
  const tests = list.split('\n').filter((line) => nameOf(line));
  const mine = deal(tests, parts, JSON.parse(readFileSync(file, 'utf8')) as Times)[nth - 1] ?? [];
  const chosen = path.join(mkdtempSync(path.join(tmpdir(), 'part-')), 'tests');
  writeFileSync(chosen, mine.join('\n'));
  const said = spawnSync('pnpm', [...playwright, '--project', screen, '--test-list', chosen], {
    cwd: here,
    stdio: 'inherit',
  });
  return said.status ?? 1;
}

function measure(id: string) {
  const api = (address: string) =>
    execFileSync('gh', ['api', `repos/{owner}/{repo}/actions/${address}`], { encoding: 'utf8', maxBuffer: 2 ** 28 });
  const { jobs } = JSON.parse(api(`runs/${id}/jobs?per_page=100`)) as { jobs: { id: number; name: string }[] };
  const logs = jobs.filter(({ name }) => name.includes('browser (')).map((job) => api(`jobs/${job.id}/logs`));
  const times = timesIn(logs.join('\n'));
  writeFileSync(file, `${JSON.stringify(times, null, 2)}\n`);
  console.info(
    `${Object.keys(times).length} tests took ${Object.values(times)
      .reduce((all, one) => all + one, 0)
      .toFixed(0)} s`,
  );
}

const [first = '', second = ''] = process.argv.slice(2);
if (first === 'times') measure(second);
else process.exitCode = run(first, second);
