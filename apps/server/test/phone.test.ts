import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { toHex, toText } from '../src/core/bytes.ts';
import { reset, Visitor } from './helpers.ts';

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const GITHUB = 'https://token.actions.githubusercontent.com';
const encoder = new TextEncoder();

const newKey = async () =>
  (await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
let github: CryptoKeyPair;
let someone: CryptoKeyPair;
beforeAll(async () => {
  [github, someone] = await Promise.all([newKey(), newKey()]);
});
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    expect(String(input)).toBe(`${GITHUB}/.well-known/jwks`);
    const jwk = (await crypto.subtle.exportKey('jwk', github.publicKey)) as JsonWebKey;
    return Response.json({ keys: [{ ...jwk, kid: 'one' }] });
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const get = (path: string) => new Visitor().fetch('GET', path);
const read = async (answer: Response) => new TextDecoder().decode(await answer.arrayBuffer());

/** GitHub's note for a job. */
async function note(more: object = {}, key = github.privateKey, head: object = {}) {
  const now = Date.now() / 1000;
  const says = {
    iss: GITHUB,
    aud: 'https://sang.test',
    exp: now + 300,
    nbf: now - 300,
    repository_id: '7',
    ref: 'refs/heads/base',
    environment: 'android-release',
    ...more,
  };
  const text = [{ alg: 'RS256', kid: 'one', ...head }, says]
    .map((part) => toText(encoder.encode(JSON.stringify(part))))
    .join('.');
  return `${text}.${toText(new Uint8Array(await crypto.subtle.sign(RSA, key, encoder.encode(text))))}`;
}
const sum = async (text: string) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));

/** Brings a version as the release job does. */
const putFile = async (code: number, file: string, token?: string, sha256?: string) =>
  new Visitor().fetch('PUT', `/app/${code}.apk`, encoder.encode(file), {
    authorization: `Bearer ${token ?? (await note())}`,
    'x-sha256': sha256 ?? (await sum(file)),
  });
const newsOf = async (code: number, file: string) => ({
  latest: {
    code,
    version: `of ${code}`,
    minCode: 0,
    bytes: file.length,
    sha256: await sum(file),
    url: `/app/${code}.apk`,
  },
  links: [{ target: 'the app' }],
});
const announce = async (code: number, file: string, token?: string) =>
  new Visitor().fetch('PUT', '/app/latest.json', await newsOf(code, file), {
    authorization: `Bearer ${token ?? (await note())}`,
  });
async function bring(code: number, file: string) {
  expect((await putFile(code, file)).status).toBe(204);
  expect((await announce(code, file)).status).toBe(204);
}

describe('the Android app', () => {
  it.each(['/app/latest.json', '/app/sang.apk', '/app/2026123101.apk', '/.well-known/assetlinks.json'])(
    'says there is none yet at %s',
    async (path) => {
      expect((await get(path)).status).toBe(404);
    },
  );

  it('gives the newest to anyone, and to an app the one it read about', async () => {
    await bring(2026123101, 'the first');
    await bring(2026123102, 'the second');

    const news = await get('/app/latest.json');
    expect(await news.json()).toEqual((await newsOf(2026123102, 'the second')).latest);
    expect(news.headers.get('cache-control')).toBe('no-cache');
    expect(await (await get('/.well-known/assetlinks.json')).json()).toEqual([{ target: 'the app' }]);

    const people = await get('/app/sang.apk');
    expect(await read(people)).toBe('the second');
    expect(people.headers.get('content-type')).toBe('application/vnd.android.package-archive');
    expect(people.headers.get('content-disposition')).toContain('Sang.apk');

    const phone = await get('/app/2026123101.apk');
    expect(await read(phone)).toBe('the first');
    expect(phone.headers.get('content-length')).toBe('9');
    expect(phone.headers.get('cache-control')).toContain('immutable');
  });

  it('gives nothing else that is kept there', async () => {
    await env.APP.put('notes.txt', 'not for you');
    expect((await get('/app/notes.txt')).status).toBe(404);
    expect((await get('/app/..%2Fnotes.txt')).status).toBe(404);
  });
});

describe('a new version of the Android app', () => {
  it('comes from the release job of our own branch, and from nowhere else', async () => {
    const wrong = [
      '',
      'not.a.note',
      await note({ repository_id: '8' }),
      await note({ ref: 'refs/heads/other' }),
      await note({ environment: 'something-else' }),
      await note({ environment: undefined }),
      await note({ aud: 'https://another.test' }),
      await note({ iss: 'https://github.example' }),
      await note({ exp: Date.now() / 1000 - 1 }),
      await note({}, someone.privateKey),
      await note({}, github.privateKey, { kid: 'two' }),
      await note({}, github.privateKey, { alg: 'none' }),
    ];
    for (const token of wrong) {
      expect((await putFile(2026123101, 'the first', token)).status).toBe(403);
      expect((await announce(2026123101, 'the first', token)).status).toBe(403);
    }
    expect((await env.APP.list()).objects).toEqual([]);
  });

  it('never takes the place of another, and never goes back', async () => {
    await bring(2026123102, 'the second');
    // The same again, after a job that broke off.
    await bring(2026123102, 'the second');
    expect((await putFile(2026123102, 'another')).status).toBe(409);
    expect(await read(await get('/app/2026123102.apk'))).toBe('the second');
    expect((await putFile(2026123101, 'the first')).status).toBe(204);
    expect((await announce(2026123101, 'the first')).status).toBe(409);
    expect(await read(await get('/app/sang.apk'))).toBe('the second');
  });

  it('counts only when its file is there, whole', async () => {
    expect((await announce(2026123101, 'the first')).status).toBe(400);
    expect((await putFile(2026123101, 'the fir', undefined, await sum('the first'))).ok).toBe(false);
    expect((await get('/app/2026123101.apk')).status).toBe(404);
    await putFile(2026123101, 'another');
    expect((await announce(2026123101, 'the first')).status).toBe(400);
    expect((await get('/app/latest.json')).status).toBe(404);
  });

  it('leaves the last few, for who is still fetching one', async () => {
    for (let code = 1; code <= 7; code++) await bring(2026123100 + code, `number ${code}`);
    expect((await get('/app/2026123102.apk')).status).toBe(404);
    expect((await get('/app/2026123103.apk')).status).toBe(200);
    expect(await read(await get('/app/sang.apk'))).toBe('number 7');
  });
});
