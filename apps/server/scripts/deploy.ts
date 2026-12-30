// Puts the built app live, on the beta or as stable: database first, then the Worker, then a look whether it works.
// If it doesn't, the version before goes back. Used by .github/workflows/deploy-beta.yml and stable.yml.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { checked } from './checked.ts';
import { cloudflare } from './cloudflare.ts';
import { betaDomain, DATABASE, SHARED, WORKER, writeConfig } from './config.ts';
import { imageOf } from './converter-image.ts';
import { keysOf } from './keys.ts';
import { isLive } from './live.ts';
import { TODAY } from './switch.ts';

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
    wranglerJson<{ name: string; uuid: string }[]>(['d1', 'list', '--json']).find((d) => d.name === DATABASE)?.uuid;
  const found = find();
  if (found) return found;
  wrangler(['d1', 'create', DATABASE, '--location', 'apac']);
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

const main = process.env.SANG_WORKER_DOMAIN;
const version = process.env.VERSION;
const which = process.argv[2] === 'stable' ? 'stable' : 'beta';
if (!main || !version) throw new Error('Set SANG_WORKER_DOMAIN and VERSION');

const there = cloudflare();
// Its clean-up at night deletes every film in the shared bucket that its own database doesn't know.
if (SHARED && (await there.timersOf(TODAY)).length) throw new Error('Turn off the timer of today’s Sang first');

const worker = await there.workerAt(main).catch(() => null);
const isMoved = worker === WORKER.stable;
if (!worker)
  console.warn('::warning::The Worker of today’s Sang was not found, so its accounts can’t sign in here yet.');
const domain = which === 'beta' ? betaDomain(main) : isMoved ? main : null;
const config = writeConfig({
  which,
  shared: SHARED,
  domain,
  databaseId: databaseId(),
  version,
  // Who had an account in today's Sang can sign in on the beta. Once this one has the address, there's nobody to ask.
  live: which === 'beta' && worker && !isMoved ? { domain: main, worker } : null,
  releasesFrom: `${process.env.GITHUB_REPOSITORY_ID} ${process.env.GITHUB_REF}`,
  // The beta has none of its own once stable works on the films.
  converter: which === 'beta' && SHARED ? null : await converter(),
});
const before = liveVersion(config);
// One Google key does for both addresses. A key that stable has for itself comes first.
const keys = { ...(which === 'stable' ? await keysOf('beta') : {}), ...(await keysOf(which)) };
// Up to here nothing was changed. Stable takes what the beta runs, which has passed.
if (which === 'beta') await checked();
wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '-c', config]);
if (Object.keys(keys).length) deployWith(keys, config);
else wrangler(['deploy', '-c', config]);
if (
  !wranglerJson<{ name: string }[]>(['secret', 'list', '--format', 'json', '-c', config]).some(
    (s) => s.name === 'SITE_SECRET',
  )
) {
  wrangler(['secret', 'put', 'SITE_SECRET', '-c', config], randomBytes(32).toString('base64url'));
}

if (!domain) {
  console.info(`Version ${version} is there as ${WORKER[which]}. It has no address yet: docs/switch.md.`);
  process.exit(0);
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
