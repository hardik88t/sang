// Nothing goes live before every check passed. The deploy gets ready while they run on machines of their own, and asks
// here at the last moment. When a pull request brought exactly these files, its checks are the ones that count, also when
// they aren't over yet: running them all twice only made both wait for machines.
//
// `node apps/server/scripts/checked.ts` says which run that is, for deploy-beta.yml to leave its own checks out.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const WORKFLOWS = path.join(import.meta.dirname, '../../../.github/workflows');
const PATIENCE_MS = 10 * 60_000;

/** What GitHub calls the checks of checks.yml when a deploy runs them. Only what it's written with today is understood. */
export function checksIn(workflow: string): string[] {
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n')).matchAll(/^ {2}(\w+):\n((?: {3,}.*\n|\s*#.*\n|\n)*)/gm);
  return [...jobs].flatMap(([, name = '', body = '']) => {
    if (name === 'all') return [];
    if (/^ {4}(name|if|uses):/m.test(body)) throw new Error(`checks.yml: what is the job ${name} called now?`);
    if (!body.includes('strategy:')) return [`checks / ${name}`];
    // One list and nothing beside it: GitHub names every part after what stands in there.
    const list = /^ {6}matrix:\n {8}part:\n((?: {10}- .+\n)+)(?! {7})/m.exec(body)?.[1];
    if (!list) throw new Error(`checks.yml: which parts has the job ${name}?`);
    return [...list.matchAll(/- (.+)/g)].map(([, part]) => `checks / ${name} (${part})`);
  });
}

export interface Job {
  name: string;
  status: string;
  conclusion: string | null;
}
/** All of them left out: GitHub then names only the job that would have called them. */
const NONE = 'checks';
/** Null as long as some still run. A check that isn't there, or was stopped or left out, didn't pass. */
export function verdict(wanted: readonly string[], jobs: readonly Job[]): 'passed' | { why: string } | null {
  const over = jobs.filter(({ name, status }) => status === 'completed' && (name === NONE || wanted.includes(name)));
  const bad = over.find(({ conclusion }) => conclusion !== 'success');
  if (bad) return { why: `${bad.name}: ${bad.conclusion}` };
  return wanted.length > 0 && wanted.every((name) => over.some((job) => job.name === name)) ? 'passed' : null;
}

type Ask = <T>(address: string) => Promise<T>;
const github =
  (repository: string, token: string): Ask =>
  async <T>(address: string) => {
    const answer = await fetch(`https://api.github.com/repos/${repository}/${address}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!answer.ok) throw new Error(`GitHub said ${answer.status}`);
    return (await answer.json()) as T;
  };

interface Run {
  id: number;
  status: string;
  conclusion: string | null;
}
const isOver = ({ status }: Run) => status === 'completed';
const isGood = (run: Run) => isOver(run) && run.conclusion === 'success';

/**
 * The checks of the pull request that this commit brings in, when they had the same files: then nothing came in beside
 * it that it didn't have. The newest run counts, whatever an older one said.
 */
export async function runBefore(commit: string, ask: Ask): Promise<Run | null> {
  type Commit = { tree: { sha: string }; parents: { sha: string }[] };
  const { tree, parents } = await ask<Commit>(`git/commits/${commit}`);
  // The first is the base branch, as it was.
  for (const { sha } of parents.slice(1)) {
    if ((await ask<Commit>(`git/commits/${sha}`)).tree.sha !== tree.sha) continue;
    const { workflow_runs: runs } = await ask<{ workflow_runs: Run[] }>(
      `actions/workflows/checks.yml/runs?head_sha=${sha}&event=pull_request&per_page=1`,
    );
    if (runs[0]) return runs[0];
  }
  return null;
}

/** What the two say together: the pull request's checks, and this run's own, which may have been left out. */
export function together(before: Run | null, own: ReturnType<typeof verdict>): ReturnType<typeof verdict> {
  if (own === 'passed' || (before && isGood(before))) return 'passed';
  return before && !isOver(before) ? null : own;
}

function here(env: NodeJS.ProcessEnv) {
  const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, GITHUB_RUN_ID: run, GITHUB_SHA: commit } = env;
  if (!repository || !token || !run || !commit) throw new Error('Only GitHub puts this live, after its checks');
  return { ask: github(repository, token), run, commit };
}

/** Comes back once this commit may go live, and throws when it may not. */
export async function checked(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const { ask, run, commit } = here(env);
  const wanted = checksIn(readFileSync(`${WORKFLOWS}/checks.yml`, 'utf8'));
  for (const end = Date.now() + PATIENCE_MS; Date.now() < end; await new Promise((done) => setTimeout(done, 2000))) {
    try {
      const before = await runBefore(commit, ask);
      const { jobs } = await ask<{ jobs: Job[] }>(`actions/runs/${run}/jobs?filter=latest&per_page=100`);
      const said = together(before, verdict(wanted, jobs));
      if (said === 'passed') return console.info('Every check passed');
      if (said) throw new Failed(`A check didn’t pass, so nothing goes live. ${said.why}`);
    } catch (error) {
      // One look that went wrong isn't an answer.
      if (error instanceof Failed) throw error;
    }
  }
  throw new Failed('The checks weren’t over in time, so nothing goes live');
}
class Failed extends Error {}

if (import.meta.main) {
  const { ask, commit } = here(process.env);
  const before = await runBefore(commit, ask);
  console.info(`run=${before && (isGood(before) || !isOver(before)) ? before.id : ''}`);
}
