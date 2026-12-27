// Nothing goes live unless every check passed: what the deploy waits for (deploy.yml),
// and what it makes of the answers (.github/wait-for-checks.sh, already-tested.sh).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deploy = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8');

test('the deploy waits for every other job, before it changes anything live', () => {
  const jobs = [...deploy.slice(deploy.indexOf('\njobs:')).matchAll(/^ {2}(\w+):\n([\s\S]*?)(?=^ {2}\w+:\n|$(?![\s\S]))/gm)];
  const names = jobs.filter(([, name]) => name !== 'deploy').flatMap(([, name, body]) => {
    const parts = /part: \[([\d, ]+)\]/.exec(body)?.[1].split(', ');
    if (parts) assert.ok(body.includes(`--test-shard=\${{ matrix.part }}/${parts.length} test/*.test.js`), 'the parts are all of the tests');
    return parts ? parts.map((n) => `${name} (${n})`) : [name];
  });
  assert.ok(names.length > 1);
  const waits = /wait-for-checks\.sh (.*)/.exec(deploy)[1].match(/'[^']+'|\S+/g).map((n) => n.replaceAll("'", ''));
  assert.deepEqual(waits.sort(), names.sort());
  const at = deploy.indexOf('wait-for-checks.sh');
  assert.ok(at < deploy.indexOf('migrations apply') && at < deploy.indexOf('wrangler deploy'));
  assert.ok(deploy.includes('run: bash .github/already-tested.sh || bash .github/wait-for-checks.sh '));
  assert.doesNotMatch(deploy, /continue-on-error|always\(\)|cancelled\(\)|failure\(\)/);
});

test('one that failed, was cancelled or never came means no', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-gate-'));
  const passes = (jobs) => {
    fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\nprintf '${jobs.map((j) => j.join('\\t')).join('\\n')}\\n'\n`, { mode: 0o755 });
    return spawnSync('bash', [path.join(root, '.github/wait-for-checks.sh'), 'tests (1)', 'web'], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, WAIT_S: '0', GITHUB_REPOSITORY: 'a/b', GITHUB_RUN_ID: '1' } }).status === 0;
  };
  const ok = (name) => [name, 'completed', 'success'];
  assert.equal(passes([ok('tests (1)'), ok('web'), ['deploy', 'in_progress', 'null']]), true);
  assert.equal(passes([ok('tests (1)'), ['web', 'completed', 'failure']]), false);
  assert.equal(passes([ok('tests (1)'), ['web', 'completed', 'cancelled']]), false);
  assert.equal(passes([ok('tests (1)'), ['web', 'completed', 'skipped']]), false);
  assert.equal(passes([ok('tests (1)'), ['web', 'in_progress', 'null']]), false);
  assert.equal(passes([ok('tests (1)')]), false);
  assert.equal(passes([ok('tests (1)'), ok('web 2')]), false);
  fs.rmSync(dir, { recursive: true });
});

test('a pull request’s own checks count only for exactly the same files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-gate-'));
  const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' }).stdout.trim();
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'x');
  const sha = git('rev-parse', 'HEAD');
  const tree = git('rev-parse', 'HEAD^{tree}');
  const known = ({ head = 'abc', files = tree, run = 'completed success https://x/1', fails = false }) => {
    fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\ncase "$2" in\n*/pulls) echo '${head}';;\n*/git/commits/*) echo '${files}';;\n*/runs*) echo '${run}'${fails ? '; exit 1' : ''};;\nesac\n`, { mode: 0o755 });
    return spawnSync('bash', [path.join(root, '.github/already-tested.sh')], { cwd: dir, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'a/b', GITHUB_SHA: sha } }).status === 0;
  };
  assert.equal(known({}), true);
  assert.equal(known({ head: '' }), false, 'pushed without a pull request');
  assert.equal(known({ files: 'f'.repeat(40) }), false, 'something else was merged meanwhile');
  assert.equal(known({ run: 'completed failure https://x/1' }), false);
  assert.equal(known({ run: 'in_progress null https://x/1' }), false);
  assert.equal(known({ run: 'null null null' }), false);
  assert.equal(known({ fails: true }), false);
  fs.rmSync(dir, { recursive: true });
});
