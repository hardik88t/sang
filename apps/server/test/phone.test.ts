import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import { reset, Visitor } from './helpers.ts';

afterEach(() => reset());

const get = (path: string) => new Visitor().fetch('GET', path);
const read = async (answer: Response) => new TextDecoder().decode(await answer.arrayBuffer());

describe('the Android app', () => {
  it.each(['/app/latest.json', '/app/sang.apk', '/app/2026123101.apk', '/.well-known/assetlinks.json'])(
    'says there is none yet at %s',
    async (path) => {
      expect((await get(path)).status).toBe(404);
    },
  );

  it('gives the newest to anyone, and to an app the one it read about', async () => {
    const latest = { code: 2026123102, version: '2026.12.31.2', minCode: 0, url: '/app/2026123102.apk' };
    await env.APP?.put('2026123101.apk', 'the first', { metadata: { bytes: 9 } });
    await env.APP?.put('2026123102.apk', 'the second');
    await env.APP?.put('latest.json', JSON.stringify(latest));

    const news = await get('/app/latest.json');
    expect(await news.json()).toEqual(latest);
    expect(news.headers.get('cache-control')).toBe('no-cache');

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
    await env.APP?.put('notes.txt', 'not for you');
    expect((await get('/app/notes.txt')).status).toBe(404);
    expect((await get('/app/..%2Fnotes.txt')).status).toBe(404);
  });
});
