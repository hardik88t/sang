// The converter's image in Cloudflare's registry. Building it, and waiting until Cloudflare has it ready to run, takes
// about two minutes. So that's done only when something in it changed, and once a month for ffmpeg's and Node's own
// fixes. Every other deploy takes the one that's there.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const TOP = path.join(import.meta.dirname, '../../..');
const DOCKERFILE = 'apps/converter/Dockerfile';
const REGISTRY = 'registry.cloudflare.com';
const NAME = 'sang-beta-converter';
const API = 'https://api.cloudflare.com/client/v4/accounts';
const KINDS = ['oci.image.index.v1', 'oci.image.manifest.v1', 'docker.distribution.manifest.v2']
  .map((kind) => `application/vnd.${kind}+json`)
  .join(', ');
const READY_MS = 5 * 60_000;
const LOOK_AGAIN_MS = 2_000;

type Ask = typeof fetch;
export interface Account {
  id: string;
  token: string;
}

/** Every file that goes into the image, as the Dockerfile's COPY lines name them. */
export function filesOf(top = TOP): string[] {
  const copied = readFileSync(path.join(top, DOCKERFILE), 'utf8').matchAll(/^COPY (.+) \S+$/gm);
  const files = [...copied]
    .flatMap(([, names = '']) => names.split(' '))
    .flatMap((name) =>
      statSync(path.join(top, name)).isDirectory()
        ? globSync(`${name}/**`, { cwd: top }).filter((file) => statSync(path.join(top, file)).isFile())
        : [name],
    );
  return [DOCKERFILE, ...files].sort();
}

/** What the image is called: the month, and what is in it. */
export function tagOf(now: Date, top = TOP): string {
  const hash = createHash('sha256');
  for (const file of filesOf(top)) {
    const bytes = readFileSync(path.join(top, file));
    hash.update(`${file}\0${bytes.length}\0`).update(bytes);
  }
  return `${now.toISOString().slice(0, 7)}-${hash.digest('hex').slice(0, 16)}`;
}

/** Builds it and puts it in the registry. */
function build(name: string): void {
  console.info('The converter changed, or the month did: building its image');
  execFileSync('docker', ['build', '--quiet', '--platform', 'linux/amd64', '-f', DOCKERFILE, '-t', name, '.'], {
    cwd: TOP,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  // What this one says isn't shown: it names the account.
  execFileSync('npx', ['wrangler', 'containers', 'push', name], {
    cwd: path.join(import.meta.dirname, '..'),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}

/** Its address, once Cloudflare can run it. */
export async function imageOf(
  { id, token }: Account,
  { tag = tagOf(new Date()), make = build, ask = fetch as Ask, pause = LOOK_AGAIN_MS } = {},
): Promise<string> {
  const post = async <T>(what: string, at: string, body: object): Promise<T> => {
    const answer = await ask(`${API}/${id}/containers${at}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!answer.ok) throw new Error(`${what}: ${answer.status}`);
    const said = (await answer.json()) as { result?: T } & T;
    return said.result ?? said;
  };
  const { password } = await post<{ password: string }>(
    'Signing in to the registry',
    `/registries/${REGISTRY}/credentials`,
    {
      expiration_minutes: 15,
      permissions: ['pull'],
    },
  );
  const find = async (): Promise<string | null> => {
    const answer = await ask(`https://${REGISTRY}/v2/${id}/${NAME}/manifests/${tag}`, {
      method: 'HEAD',
      headers: { authorization: `Basic ${Buffer.from(`v1:${password}`).toString('base64')}`, accept: KINDS },
      signal: AbortSignal.timeout(30_000),
    });
    if (answer.status === 404) return null;
    const digest = answer.headers.get('docker-content-digest');
    if (!answer.ok || !digest) throw new Error(`The registry: ${answer.status}`);
    return digest;
  };
  let digest = await find();
  if (!digest) {
    make(`${NAME}:${tag}`);
    digest = await find();
    if (!digest) throw new Error('The image was built, and isn’t in the registry');
  }
  const image = `${REGISTRY}/${id}/${NAME}@${digest}`;
  for (const end = Date.now() + READY_MS; Date.now() < end; ) {
    const { status } = await post<{ status: string }>('Getting the image ready', '/image-preparations', { image });
    if (status === 'ready') return image;
    if (status !== 'pending') throw new Error(`Getting the image ready: ${status}`);
    await new Promise((done) => setTimeout(done, pause));
  }
  throw new Error('Cloudflare took too long to get the image ready');
}
