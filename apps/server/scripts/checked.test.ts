import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { checksIn, runBefore, together, verdict } from './checked.ts';

const root = `${import.meta.dirname}/../../..`;
const workflow = readFileSync(`${root}/.github/workflows/checks.yml`, 'utf8');
const deploy = readFileSync(`${import.meta.dirname}/deploy.ts`, 'utf8');

test('the deploy waits for every check there is', () => {
  const names = checksIn(workflow);
  const needs = /^ {2}all:\n[\s\S]*?needs: \[(.+)\]/m.exec(workflow)?.[1]?.split(', ') ?? [];
  expect(new Set(names.map((name) => /^checks \/ (\w+)/.exec(name)?.[1]))).toEqual(new Set(needs));
  const parts = names.filter((name) => name.startsWith('checks / browser (phone '));
  expect(parts.length).toBeGreaterThan(1);
  expect(parts).toEqual(parts.map((_, n) => `checks / browser (phone ${n + 1}/${parts.length})`));
});

test('and before it changes anything', () => {
  const asks = deploy.indexOf('await checked()');
  expect(asks).toBeGreaterThan(0);
  for (const step of ["'migrations'", 'deployWith(keys', "['deploy'", "['secret'"]) {
    expect(deploy.indexOf(step, deploy.indexOf('const there'))).toBeGreaterThan(asks);
  }
});

test('says so when the checks are written in a way it doesn’t know', () => {
  const job = (body: string) => `on: push\njobs:\n  code:\n    runs-on: x\n${body}  all:\n    needs: [code]\n`;
  expect(checksIn(job(''))).toEqual(['checks / code']);
  expect(checksIn(job('    strategy:\n      matrix:\n        part:\n          - a 1/2\n          - a 2/2\n'))).toEqual([
    'checks / code (a 1/2)',
    'checks / code (a 2/2)',
  ]);
  expect(() => checksIn(job('    name: another\n'))).toThrow();
  expect(() =>
    checksIn(job('    strategy:\n      matrix:\n        part:\n          - a\n        screen: [b]\n')),
  ).toThrow();
});

test('one that failed, was stopped, left out or never came means no', () => {
  const job = (name: string, conclusion: string | null = 'success') => ({
    name,
    conclusion,
    status: conclusion ? 'completed' : 'in_progress',
  });
  const say = (...jobs: ReturnType<typeof job>[]) => verdict(['a', 'b'], jobs);
  expect(say(job('a'), job('b'), job('deploy', null))).toBe('passed');
  expect(say(job('a'), job('b', null))).toBeNull();
  expect(say(job('a'), job('c'))).toBeNull();
  for (const how of ['failure', 'cancelled', 'skipped', 'timed_out'])
    expect(say(job('a', null), job('b', how))).toEqual({ why: `b: ${how}` });
  expect(say(job('checks', 'skipped'))).toEqual({ why: 'checks: skipped' });
  expect(verdict([], [job('a')])).toBeNull();
});

test('a pull request’s own checks count only for exactly the same files', async () => {
  const run = { id: 7, status: 'completed', conclusion: 'success' };
  const known = ({ files = 'same', parents = ['base', 'branch'], runs = [run] }) =>
    runBefore('merge', async <T>(address: string) => {
      const answer = address.startsWith('actions')
        ? { workflow_runs: runs }
        : address === 'git/commits/merge'
          ? { tree: { sha: 'same' }, parents: parents.map((sha) => ({ sha })) }
          : { tree: { sha: address === 'git/commits/branch' ? files : 'older' }, parents: [] };
      return answer as T;
    });
  expect(await known({})).toEqual(run);
  expect(await known({ files: 'others' })).toBeNull();
  expect(await known({ parents: ['branch'] }), 'pushed without a pull request').toBeNull();
  expect(await known({ runs: [] })).toBeNull();
});

test('either the pull request’s checks or its own have to pass', () => {
  const run = (status: string, conclusion: string | null = null) => ({ id: 7, status, conclusion });
  const bad = { why: 'checks: skipped' };
  expect(together(run('completed', 'success'), bad)).toBe('passed');
  expect(together(run('completed', 'success'), null)).toBe('passed');
  expect(together(run('in_progress'), bad), 'its own were left out').toBeNull();
  expect(together(run('queued'), null)).toBeNull();
  for (const how of ['failure', 'cancelled']) {
    expect(together(run('completed', how), bad)).toEqual(bad);
    expect(together(run('completed', how), null)).toBeNull();
    expect(together(run('completed', how), 'passed')).toBe('passed');
  }
  expect(together(null, bad)).toEqual(bad);
  expect(together(null, null)).toBeNull();
});
