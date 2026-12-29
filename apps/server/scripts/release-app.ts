// Brings the app that build-app.ts made to the site, which gives it to phones: src/phone/release.ts takes it in.
// Used by .github/workflows/android.yml. It has no key at all, only the print the signing key leaves, and GitHub's
// word that this is the release job.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { assetLinks, fingerprint, type Latest, newest } from './app-version.ts';
import { betaSite, need, OUT } from './release.ts';

const site = betaSite();
const key = fingerprint(need('SANG_APP_FINGERPRINT'));
const apk = `${OUT}/sang.apk`;
const latest = JSON.parse(readFileSync(`${OUT}/latest.json`, 'utf8')) as Latest;

// A phone only takes an update signed with the key it knows, so a wrong one must never get out.
const signed = execFileSync(need('APKSIGNER'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
const print = /certificate SHA-256 digest: ([0-9a-f]{64})/.exec(signed)?.[1];
if (!print || fingerprint(print) !== key) throw new Error('This is not signed with the key phones know');

/** GitHub's signed note that says which job this is. It's good for this site only, and for some minutes. */
async function note(): Promise<string> {
  const answer = await fetch(`${need('ACTIONS_ID_TOKEN_REQUEST_URL')}&${new URLSearchParams({ audience: site })}`, {
    headers: { authorization: `Bearer ${need('ACTIONS_ID_TOKEN_REQUEST_TOKEN')}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!answer.ok) throw new Error(`GitHub gave no note: ${answer.status}`);
  return ((await answer.json()) as { value: string }).value;
}

async function bring(path: string, body: Uint8Array<ArrayBuffer> | string, headers: Record<string, string>) {
  const answer = await fetch(`${site}${path}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${await note()}`, ...headers },
    body,
    signal: AbortSignal.timeout(120_000),
  });
  if (!answer.ok) throw new Error(`The site didn't take ${path}: ${answer.status} ${await answer.text()}`);
}

await bring(latest.url, new Uint8Array(readFileSync(apk)), { 'x-sha256': latest.sha256 });
// Last, because from here on phones ask for the file it names.
const news = JSON.stringify({ latest, links: assetLinks(key) });
await bring('/app/latest.json', news, { 'content-type': 'application/json' });

if ((await newest(site))?.code !== latest.code) throw new Error('The site names another version');
const got = await fetch(`${site}${latest.url}`, { signal: AbortSignal.timeout(60_000) });
const sum = createHash('sha256')
  .update(Buffer.from(await got.arrayBuffer()))
  .digest('hex');
if (sum !== latest.sha256) throw new Error('The site gives out another file');
console.info(`Version ${latest.version} is out: ${(latest.bytes / 1e6).toFixed(1)} MB.`);
