// Puts the built app on the beta address: database first, then the Worker, then a look whether it works.
// If it doesn't, the version before goes back. Used by .github/workflows/deploy-beta.yml.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { APP_BUCKET, betaDomain, writeConfig } from './config.ts';

const NAME = 'sang-beta';
const folder = `${import.meta.dirname}/..`;

function wrangler(args: string[], input?: string): string {
  return execFileSync('npx', ['wrangler', ...args], {
    cwd: folder,
    encoding: 'utf8',
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'],
    ...(input === undefined ? {} : { input }),
  });
}
const wranglerJson = <T>(args: string[]): T => JSON.parse(wrangler(args)) as T;

function databaseId(): string {
  const find = () =>
    wranglerJson<{ name: string; uuid: string }[]>(['d1', 'list', '--json']).find((d) => d.name === NAME)?.uuid;
  const found = find();
  if (found) return found;
  wrangler(['d1', 'create', NAME, '--location', 'apac']);
  const made = find();
  if (!made) throw new Error('The database was not made');
  return made;
}

/** Makes the bucket the first time. Without it the site works, only the Android app can't be had from it. */
function hasBucket(name: string): boolean {
  try {
    wrangler(['r2', 'bucket', 'info', name, '--json']);
    return true;
  } catch {
    try {
      wrangler(['r2', 'bucket', 'create', name, '--location', 'apac']);
      return true;
    } catch {
      console.warn(`::warning::There is no bucket ${name}, and it could not be made. May the token use R2?`);
      return false;
    }
  }
}

/** The version that is live now; null on the very first deploy. */
function liveVersion(config: string): string | null {
  try {
    const { versions } = wranglerJson<{ versions: { version_id: string; percentage: number }[] }>([
      'deployments',
      'status',
      '--json',
      '-c',
      config,
    ]);
    return versions.find((v) => v.percentage === 100)?.version_id ?? null;
  } catch {
    return null;
  }
}

async function answers(domain: string, version: string, seconds: number): Promise<boolean> {
  const end = Date.now() + seconds * 1000;
  let said = '';
  while (Date.now() < end) {
    try {
      const answer = await fetch(`https://${domain}/api/health`, { signal: AbortSignal.timeout(10_000) });
      said = `${answer.status}`;
      const body = (await answer.json()) as { ok?: boolean; version?: string };
      if (body.ok && body.version === version) return true;
      said += ` ${JSON.stringify(body)}`;
    } catch (error) {
      said = error instanceof Error ? error.message : String(error);
    }
    await new Promise((done) => setTimeout(done, 1500));
  }
  console.error(`It does not answer as version ${version}. Last: ${said}`);
  return false;
}

const live = process.env.SANG_WORKER_DOMAIN;
const version = process.env.VERSION;
if (!live || !version) throw new Error('Set SANG_WORKER_DOMAIN and VERSION');

const domain = betaDomain(live);
const config = writeConfig({ domain, databaseId: databaseId(), version, app: hasBucket(APP_BUCKET) });
const before = liveVersion(config);
wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '-c', config]);
wrangler(['deploy', '-c', config]);
if (
  !wranglerJson<{ name: string }[]>(['secret', 'list', '--format', 'json', '-c', config]).some(
    (s) => s.name === 'SITE_SECRET',
  )
) {
  wrangler(['secret', 'put', 'SITE_SECRET', '-c', config], randomBytes(32).toString('base64url'));
}

// The first time, Cloudflare still has to make the address and its certificate.
if (await answers(domain, version, before ? 60 : 300)) console.info(`Version ${version} is live.`);
else {
  if (before) wrangler(['rollback', before, '-y', '-m', `Version ${version} did not answer`, '-c', config]);
  console.error(before ? 'The version before is back.' : 'There was no version before to go back to.');
  process.exit(1);
}
