// Puts the built app on the beta address: database first, then the Worker, then a look whether it works.
// If it doesn't, the version before goes back. Used by .github/workflows/deploy-beta.yml.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { betaDomain, writeConfig } from './config.ts';
import { imageOf } from './converter-image.ts';
import { keysOf } from './keys.ts';
import { isLive } from './live.ts';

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
/** The keys go along with the code: never in a file, nor on a command line. */
function deployWith(keys: Record<string, string>, config: string) {
  // `cat`, because Node's own way in is a socket, and wrangler can't open that as a file.
  const command = 'cat | npx wrangler deploy --secrets-file /dev/stdin -c "$0"';
  execFileSync('sh', ['-c', command, config], {
    cwd: folder,
    input: JSON.stringify(keys),
    stdio: ['pipe', 'ignore', 'inherit'],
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

/** The program that converts films. Without it they stay as they come, and devices that can't play one say so. */
async function converter(): Promise<string | null> {
  const { CLOUDFLARE_ACCOUNT_ID: id, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!id || !token) return null;
  try {
    return await imageOf({ id, token });
  } catch (error) {
    // Only what this script says itself: a program's own words may name the account.
    const why = error instanceof Error && !('stderr' in error) ? error.message : 'it couldn’t be built';
    console.warn(`::warning::Films aren’t converted with this version (${why}). May the token use Containers?`);
    return null;
  }
}

/** The Worker behind an address; null when Cloudflare doesn't say. */
async function workerAt(hostname: string): Promise<string | null> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const answer = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/workers/domains?${new URLSearchParams({ hostname })}`,
    { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, signal: AbortSignal.timeout(20_000) },
  );
  if (!answer.ok) return null;
  const { result } = (await answer.json()) as { result: { hostname: string; service: string }[] };
  return result.find((d) => d.hostname === hostname)?.service ?? null;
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

const live = process.env.SANG_WORKER_DOMAIN;
const version = process.env.VERSION;
if (!live || !version) throw new Error('Set SANG_WORKER_DOMAIN and VERSION');

const domain = betaDomain(live);
const worker = await workerAt(live).catch(() => null);
if (!worker)
  console.warn('::warning::The Worker of today’s Sang was not found, so its accounts can’t sign in here yet.');
const config = writeConfig({
  domain,
  databaseId: databaseId(),
  version,
  live: worker ? { domain: live, worker } : null,
  releasesFrom: `${process.env.GITHUB_REPOSITORY_ID} ${process.env.GITHUB_REF}`,
  converter: await converter(),
});
const before = liveVersion(config);
wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '-c', config]);
const keys = await keysOf('beta');
if (Object.keys(keys).length) deployWith(keys, config);
else wrangler(['deploy', '-c', config]);
if (
  !wranglerJson<{ name: string }[]>(['secret', 'list', '--format', 'json', '-c', config]).some(
    (s) => s.name === 'SITE_SECRET',
  )
) {
  wrangler(['secret', 'put', 'SITE_SECRET', '-c', config], randomBytes(32).toString('base64url'));
}

// The first time, Cloudflare still has to make the address and its certificate.
const wrong = await isLive(domain, version, { patience: before ? 60_000 : 300_000 });
if (!wrong) console.info(`Version ${version} is live.`);
else {
  console.error(`Version ${version} does not work. Last: ${wrong}`);
  if (before) wrangler(['rollback', before, '-y', '-m', `Version ${version} did not work`, '-c', config]);
  console.error(before ? 'The version before is back.' : 'There was no version before to go back to.');
  process.exit(1);
}
