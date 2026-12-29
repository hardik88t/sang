// Puts the built app on the beta address: database first, then the Worker, then a look whether it works.
// If it doesn't, the version before goes back. Used by .github/workflows/deploy-beta.yml.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { APP_STORE, betaDomain, FILM_STORE, writeConfig } from './config.ts';
import { keysOf } from './keys.ts';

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

/** Where the Android app's file is kept, made the first time. Without it the site works, only the app isn't on it. */
function appStore(): string | null {
  const find = () =>
    wranglerJson<{ id: string; title: string }[]>(['kv', 'namespace', 'list']).find((s) => s.title === APP_STORE)?.id;
  try {
    const found = find();
    if (found) return found;
    wrangler(['kv', 'namespace', 'create', APP_STORE]);
    return find() ?? null;
  } catch {
    console.warn('::warning::There is no place for the Android app. May the token use Workers KV?');
    return null;
  }
}

/** Where films are kept, made the first time. Without it films play from their own links only. */
function filmStore(): string | null {
  const isThere = () => {
    try {
      wrangler(['r2', 'bucket', 'info', FILM_STORE, '--json']);
      return true;
    } catch {
      return false;
    }
  };
  if (isThere()) return FILM_STORE;
  try {
    wrangler(['r2', 'bucket', 'create', FILM_STORE, '--location', 'apac']);
  } catch {
    // Said below, unless it's there after all.
  }
  if (isThere()) return FILM_STORE;
  console.warn('::warning::There is no bucket for films. May the token use R2?');
  return null;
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

/** What the site says is wrong with it; null: nothing. It asks for the database, a page and one of its files. */
async function trouble(domain: string, version: string): Promise<string | null> {
  const get = (path: string) => fetch(`https://${domain}${path}`, { signal: AbortSignal.timeout(10_000) });
  try {
    const health = await get('/api/health');
    const said = await health.text();
    if (!health.ok || (JSON.parse(said) as { version?: string }).version !== version)
      return `health: ${health.status} ${said.slice(0, 200)}`;
    const page = await get('/');
    const script = /src="(\/assets\/[^"]+)"/.exec(await page.text())?.[1];
    if (!page.ok || !script) return `page: ${page.status}`;
    const file = await get(script);
    return file.ok ? null : `${script}: ${file.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Well five times in a row: a new version reaches Cloudflare's machines one after the other. */
async function works(domain: string, version: string, seconds: number): Promise<boolean> {
  const end = Date.now() + seconds * 1000;
  let wrong: string | null = null;
  for (let well = 0; Date.now() < end; ) {
    wrong = await trouble(domain, version);
    well = wrong ? 0 : well + 1;
    if (well === 5) return true;
    await new Promise((done) => setTimeout(done, wrong ? 1500 : 200));
  }
  console.error(`Version ${version} does not work. Last: ${wrong}`);
  return false;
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
  app: appStore(),
  films: filmStore(),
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
if (await works(domain, version, before ? 60 : 300)) console.info(`Version ${version} is live.`);
else {
  if (before) wrangler(['rollback', before, '-y', '-m', `Version ${version} did not work`, '-c', config]);
  console.error(before ? 'The version before is back.' : 'There was no version before to go back to.');
  process.exit(1);
}
