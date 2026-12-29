// Puts the app that build-app.ts made where phones get it: the Worker's /app addresses.
// Used by .github/workflows/android.yml. It never has the signing key, only the print that key leaves.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { assetLinks, fingerprint, type Latest, newest } from './app-version.ts';
import { APP_STORE } from './config.ts';
import { betaSite, need, OUT } from './release.ts';

const site = betaSite();
const key = fingerprint(need('SANG_APP_FINGERPRINT'));
const apk = `${OUT}/sang.apk`;
const latest = JSON.parse(readFileSync(`${OUT}/latest.json`, 'utf8')) as Latest;

// A phone only takes an update signed with the key it knows, so a wrong one must never get out.
const signed = execFileSync(need('APKSIGNER'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
const print = /certificate SHA-256 digest: ([0-9a-f]{64})/.exec(signed)?.[1];
if (!print || fingerprint(print) !== key) throw new Error('This is not signed with the key phones know');

const wrangler = (args: string[]) =>
  execFileSync('npx', ['wrangler', ...args], {
    cwd: `${import.meta.dirname}/..`,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });

const stores = JSON.parse(wrangler(['kv', 'namespace', 'list'])) as { id: string; title: string }[];
const store = stores.find((s) => s.title === APP_STORE)?.id;
if (!store) throw new Error('There is no place for the app yet; a deploy of the beta makes it');

function upload(name: string, file: string) {
  const metadata = JSON.stringify({ bytes: statSync(file).size });
  const where = ['--namespace-id', store ?? '', '--remote'];
  wrangler(['kv', 'key', 'put', name, '--path', file, '--metadata', metadata, ...where]);
}

writeFileSync(`${OUT}/assetlinks.json`, JSON.stringify(assetLinks(key)));
upload(`${latest.code}.apk`, apk);
upload('assetlinks.json', `${OUT}/assetlinks.json`);
// Last, because from here on phones ask for the file it names.
upload('latest.json', `${OUT}/latest.json`);

// Cloudflare may answer with the version before for a minute.
const end = Date.now() + 180_000;
while ((await newest(site))?.code !== latest.code) {
  if (Date.now() > end) throw new Error('The site still names another version');
  await new Promise((done) => setTimeout(done, 5000));
}
const got = await fetch(`${site}${latest.url}`, { signal: AbortSignal.timeout(60_000) });
const sum = createHash('sha256')
  .update(Buffer.from(await got.arrayBuffer()))
  .digest('hex');
if (sum !== latest.sha256) throw new Error('The site gives out another file');
console.info(`Version ${latest.version} is out: ${(latest.bytes / 1e6).toFixed(1)} MB.`);
