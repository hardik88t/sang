import * as z from 'zod/mini';
import { toBytes, toHex } from '../core/bytes.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import { APK, NEWEST } from './files.ts';

// A new version of the Android app comes from one place only: the release job in .github/workflows/android.yml, for
// the branch this Sang was put live from. GitHub signs a note that says which job is asking, so there is no key for
// this anywhere. Whether the app is signed with the key phones know, that job has looked at already.

const GITHUB = 'https://token.actions.githubusercontent.com';
/** Only the release job may use this environment of the repository. */
const ENVIRONMENT = 'android-release';
/** So many versions stay, for phones that are in the middle of fetching one. */
const KEPT = 5;

const Head = z.object({ alg: z.literal('RS256'), kid: z.string() });
const Note = z.object({
  iss: z.literal(GITHUB),
  aud: z.string(),
  exp: z.number(),
  nbf: z.number(),
  repository_id: z.string(),
  ref: z.string(),
  environment: z.string(),
});
const Keys = z.object({ keys: z.array(z.looseObject({ kid: z.string(), kty: z.string() })) });

const partOf = (text: string): unknown => JSON.parse(new TextDecoder().decode(toBytes(text)));

/** Whether GitHub says that this comes from our own release job. */
async function isRelease(request: Request, env: Env): Promise<boolean> {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const [head = '', note = '', mac = ''] = token.split('.');
  try {
    const { kid } = Head.parse(partOf(head));
    const says = Note.parse(partOf(note));
    const now = Date.now() / 1000;
    const isOurs =
      `${says.repository_id} ${says.ref}` === env.RELEASES_FROM &&
      says.environment === ENVIRONMENT &&
      says.aud === new URL(request.url).origin &&
      says.exp > now &&
      says.nbf < now + 60;
    if (!isOurs) return false;
    const answer = await fetch(`${GITHUB}/.well-known/jwks`, { signal: AbortSignal.timeout(10_000) });
    const jwk = Keys.parse(await answer.json()).keys.find((key) => key.kid === kid);
    if (!jwk) return false;
    const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', jwk, rsa, false, ['verify']);
    return await crypto.subtle.verify(rsa, key, toBytes(mac), new TextEncoder().encode(`${head}.${note}`));
  } catch {
    return false;
  }
}

export async function onlyRelease(request: Request, env: Env): Promise<void> {
  if (!(await isRelease(request, env))) refuse('not_allowed', 'Only the release job may do this');
}

/** A version's file. It counts for nobody until `latest.json` names it. What is there already is never replaced. */
export async function keepApp(env: Env, file: string, request: Request): Promise<void> {
  const sha256 = request.headers.get('x-sha256') ?? '';
  if (!/^[0-9a-f]{64}$/.test(sha256) || !request.body) refuse('bad_input', 'It needs a file and its SHA-256');
  // The bucket works the sum out itself, and refuses a file that has another one.
  const put = await env.APP.put(file, request.body, {
    sha256,
    httpMetadata: { contentType: APK },
    onlyIf: new Headers({ 'if-none-match': '*' }),
  });
  if (put) return;
  const there = await env.APP.head(file);
  if (sumOf(there) !== sha256) refuse('taken', 'There is another file with this number');
}
const sumOf = (file: R2Object | null) => toHex(new Uint8Array(file?.checksums.sha256 ?? new ArrayBuffer(0)));

/** The same fields as `Latest` in scripts/app-version.ts. */
const Latest = z.object({
  code: z.int(),
  version: z.string(),
  minCode: z.int(),
  bytes: z.int(),
  sha256: z.string(),
  url: z.string(),
});
export const Release = z.object({ latest: Latest, links: z.array(z.looseObject({})) });

/** From here on phones fetch this version. */
export async function announce(env: Env, { latest, links }: z.infer<typeof Release>): Promise<void> {
  const { code, sha256, bytes, url } = latest;
  const file = `${code}.apk`;
  const [there, before] = await Promise.all([
    env.APP.head(file),
    env.APP.get(NEWEST).then((now) => now?.json<z.infer<typeof Latest>>()),
  ]);
  if (url !== `/app/${file}` || there?.size !== bytes || sumOf(there) !== sha256)
    refuse('bad_input', 'That file is not here');
  if (before && before.code > code) refuse('taken', 'There is a newer one already');
  await env.APP.put('assetlinks.json', JSON.stringify(links));
  await env.APP.put(NEWEST, JSON.stringify(latest));
  const { objects } = await env.APP.list();
  const old = objects
    .flatMap(({ key }) => (key.endsWith('.apk') ? [Number.parseInt(key, 10)] : []))
    .toSorted((a, b) => b - a)
    .slice(KEPT);
  if (old.length) await env.APP.delete(old.map((one) => `${one}.apk`));
}
