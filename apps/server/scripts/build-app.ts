// Builds the Android app for the beta and signs it. release-app.ts puts it out.
// They are two, because this one has the signing key and that one the key to the site: neither ever sees the other's.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { type Latest, newest, nextCode, versionOf } from './app-version.ts';
import { ANDROID, betaSite, need, OUT } from './release.ts';

/** Raise it only when the site stops working with older apps: they then ask to be updated before anything else. */
const OLDEST_USABLE = 0;

const site = betaSite();
for (const name of ['SANG_KEYSTORE', 'SANG_KEYSTORE_PASSWORD']) need(name);
const before = await newest(site);
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format().replaceAll('-', '');
const code = nextCode(day, before?.code ?? null);
const version = versionOf(code);

execFileSync(
  './gradlew',
  [
    // Nothing of it stays behind, with the key in its memory, while the next steps run.
    '--no-daemon',
    '-Pkotlin.compiler.execution.strategy=in-process',
    '--no-configuration-cache',
    `-Psang.origin=${site}`,
    `-Psang.code=${code}`,
    `-Psang.version=${version}`,
    ':app:assembleRelease',
  ],
  { cwd: ANDROID, stdio: 'inherit' },
);
mkdirSync(OUT, { recursive: true });
copyFileSync(`${ANDROID}/app/build/outputs/apk/release/app-release.apk`, `${OUT}/sang.apk`);
const bytes = readFileSync(`${OUT}/sang.apk`);
const latest: Latest = {
  code,
  version,
  minCode: OLDEST_USABLE,
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  url: `/app/${code}.apk`,
};
writeFileSync(`${OUT}/latest.json`, JSON.stringify(latest));
