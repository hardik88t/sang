// Builds the Android app for the beta, signs it, and puts it where phones get it: the Worker's /app addresses.
// Used by .github/workflows/android.yml, which has the key; it is never in this repository.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { assetLinks, fingerprint, type Latest, nextCode, versionOf } from './app-version.ts';
import { APP_BUCKET, betaDomain } from './config.ts';

/** Raise it only when the site stops working with older apps: they then ask to be updated before anything else. */
const OLDEST_USABLE = 0;

const server = `${import.meta.dirname}/..`;
const android = `${server}/../../android`;

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

const domain = betaDomain(need('SANG_WORKER_DOMAIN'));
if (process.env.GITHUB_ACTIONS) console.info(`::add-mask::${domain}`); // the log is public
const site = `https://${domain}`;
const key = fingerprint(need('SANG_APP_FINGERPRINT'));
for (const name of ['SANG_KEYSTORE', 'SANG_KEYSTORE_PASSWORD']) need(name);

async function newest(): Promise<Latest | null> {
  const answer = await fetch(`${site}/app/latest.json`, { signal: AbortSignal.timeout(20_000) });
  if (answer.status === 404) return null;
  // Not knowing the last number could give a lower one, which phones refuse.
  if (!answer.ok) throw new Error(`The site answered ${answer.status} when asked for the newest app`);
  return (await answer.json()) as Latest;
}

function upload(name: string, file: string, type: string) {
  const args = ['r2', 'object', 'put', `${APP_BUCKET}/${name}`, '--remote', '--file', file, '--content-type', type];
  execFileSync('npx', ['wrangler', ...args], { cwd: server, stdio: ['ignore', 'ignore', 'inherit'] });
}

const before = await newest();
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format().replaceAll('-', '');
const code = nextCode(day, before?.code ?? null);
const version = versionOf(code);

execFileSync(
  './gradlew',
  [
    '--no-configuration-cache',
    `-Psang.origin=${site}`,
    `-Psang.code=${code}`,
    `-Psang.version=${version}`,
    ':app:assembleRelease',
  ],
  { cwd: android, stdio: 'inherit' },
);
const apk = `${android}/app/build/outputs/apk/release/app-release.apk`;

// A phone only takes an update signed with the key it knows, so a wrong one must never get out.
const signed = execFileSync(need('APKSIGNER'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
const print = /certificate SHA-256 digest: ([0-9a-f]{64})/.exec(signed)?.[1];
if (!print || fingerprint(print) !== key) throw new Error('This is not signed with the key phones know');

const bytes = readFileSync(apk);
const latest: Latest = {
  code,
  version,
  minCode: OLDEST_USABLE,
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  url: `/app/${code}.apk`,
};
const notes = `${android}/build`;
writeFileSync(`${notes}/latest.json`, JSON.stringify(latest));
writeFileSync(`${notes}/assetlinks.json`, JSON.stringify(assetLinks(key)));

upload(`${code}.apk`, apk, 'application/vnd.android.package-archive');
upload('assetlinks.json', `${notes}/assetlinks.json`, 'application/json');
// Last, because from here on phones ask for the file it names.
upload('latest.json', `${notes}/latest.json`, 'application/json');

const got = await fetch(`${site}${latest.url}`, { signal: AbortSignal.timeout(60_000) });
const sum = createHash('sha256')
  .update(Buffer.from(await got.arrayBuffer()))
  .digest('hex');
if (sum !== latest.sha256 || (await newest())?.code !== code) throw new Error('The site gives out something else');
console.info(`Version ${version} is out: ${(bytes.length / 1e6).toFixed(1)} MB.`);
