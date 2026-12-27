// The converter's image in Cloudflare's registry, for a deploy (deploy.yml). Building
// it, and waiting while Cloudflare gets it ready to run, takes about two minutes, so
// that's done only when something in converter/ changed, and once a month for ffmpeg's
// and Node's own fixes. Any other deploy uses the one that's there.
//   node worker/converter-image.mjs   prints its address, for SANG_CONVERTER_IMAGE
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOST = 'registry.cloudflare.com';
const NAME = 'sang-converter';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const MANIFESTS = ['application/vnd.oci.image.index.v1+json', 'application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', ');

/** What the image is called: the month, and what's in the folder. */
export function imageTag(dir = path.join(HERE, '..', 'converter'), now = new Date()) {
  const hash = crypto.createHash('sha256');
  for (const f of fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort()) {
    const bytes = fs.readFileSync(path.join(dir, f));
    hash.update(`${f}\0${bytes.length}\0`).update(bytes);
  }
  return `${now.toISOString().slice(0, 7)}-${hash.digest('hex').slice(0, 16)}`;
}

/** Its address, made and got ready first if it isn't there. `build(tag)` builds and pushes it. */
export async function converterImage({ account, token, tag, build, get = fetch, wait = 2000, tries = 300 }) {
  const api = async (at, body) => {
    const res = await get(`https://api.cloudflare.com/client/v4/accounts/${account}/containers${at}`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    });
    const said = await res.json().catch(() => ({}));
    if (!res.ok || said.success === false) throw new Error(`Cloudflare answered ${res.status} to ${at}: ${JSON.stringify(said.errors ?? said.error ?? '')}`);
    return said.result ?? said;
  };
  const { password } = await api(`/registries/${HOST}/credentials`, { expiration_minutes: 15, permissions: ['pull'] });
  const find = async () => {
    const res = await get(`https://${HOST}/v2/${account}/${NAME}/manifests/${tag}`, {
      method: 'HEAD', headers: { Authorization: `Basic ${Buffer.from(`v1:${password}`).toString('base64')}`, Accept: MANIFESTS }, signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 404) return null;
    const digest = res.headers.get('docker-content-digest');
    if (!res.ok || !/^sha256:[a-f0-9]{64}$/.test(digest || '')) throw new Error(`The registry answered ${res.status}`);
    return digest;
  };
  let digest = await find();
  if (!digest) {
    await build(`${NAME}:${tag}`);
    digest = await find();
    if (!digest) throw new Error('The image was built, but isn’t in the registry');
  }
  const image = `${HOST}/${account}/${NAME}@${digest}`;
  for (let n = 0; n < tries; n++) {
    const { status, reason } = await api('/image-preparations', { image });
    if (status === 'ready') return image;
    if (status !== 'pending') throw new Error(`Cloudflare couldn’t get the image ready: ${reason || status}`);
    await new Promise((r) => { setTimeout(r, wait); });
  }
  throw new Error('Cloudflare took too long to get the image ready');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  const build = (name) => {
    console.error(`Building ${name}`);
    const { status } = spawnSync('npx', ['-y', 'wrangler', 'containers', 'build', path.join(HERE, '..', 'converter'), '--tag', name, '--push'], { stdio: ['ignore', 2, 2] });
    if (status) throw new Error('The image couldn’t be built');
  };
  console.log(await converterImage({ account, token, tag: imageTag(), build }));
}
