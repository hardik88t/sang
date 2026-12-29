import { CLOSE, routes } from '@sang/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { reset, Visitor } from './helpers.ts';

afterEach(() => reset());

describe('the way in', () => {
  it('says who you are', async () => {
    const page = new Visitor();
    expect(await page.call(routes.auth.me, {})).toMatchObject({ viewer: null, first: true });
    await page.signIn('ann');
    expect(await page.call(routes.auth.me, {})).toMatchObject({
      viewer: { username: 'ann', role: 'user' },
      first: false,
    });
  });

  it('is up', async () => {
    const answer = await new Visitor().fetch('GET', '/api/health');
    expect(await answer.json()).toEqual({ ok: true, version: 'dev' });
  });

  // Every route of the contract is asked for by nobody, so a new one can't be forgotten.
  const all = Object.values(routes).flatMap((area) => Object.values(area));
  it.each(all.filter((r) => r.auth !== 'none').map((r) => [r.method, r.path] as const))(
    '%s %s needs a sign-in [Q-155]',
    async (method, path) => {
      const page = new Visitor();
      const answer = await page.fetch(
        method,
        path.replaceAll(/:\w+/g, 'x'),
        method === 'GET' || method === 'DELETE' ? undefined : {},
      );
      expect(answer.status).toBe(401);
      expect(await answer.json()).toMatchObject({ error: { code: 'signed_out' } });
    },
  );

  it.each(['/ws/rooms/film-night-abcdefgh', '/ws/me'])('%s needs one too [Q-155]', async (path) => {
    const { status, webSocket } = await new Visitor().fetch('GET', path, undefined, { upgrade: 'websocket' });
    expect(status).toBe(101);
    // A page can only read the number a connection closes with: this one says to sign in.
    const closed = new Promise<number>((done) => webSocket?.addEventListener('close', ({ code }) => done(code)));
    webSocket?.accept();
    expect(await closed).toBe(CLOSE.signedOut);
  });

  it('takes a change only from our own page', async () => {
    const page = await new Visitor().signIn();
    for (const [origin, headers, status] of [
      ['https://elsewhere.test', {}, 403],
      [null, {}, 403],
      [null, { 'sec-fetch-site': 'cross-site' }, 403],
      [null, { 'sec-fetch-site': 'same-origin' }, 200],
      ['https://sang.test', {}, 200],
    ] as const) {
      page.origin = origin;
      expect((await page.fetch('POST', '/api/rooms', { name: 'Room' }, headers)).status, String(origin)).toBe(status);
    }
  });

  it('refuses what is not as agreed, and says which field', async () => {
    const page = await new Visitor().signIn();
    const answer = await page.fetch('POST', '/api/rooms', { name: '   ' });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: { code: 'bad_input', text: 'Give the room a name', field: 'name' } });
    expect((await page.fetch('POST', '/api/rooms', undefined, { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await page.fetch('POST', '/api/rooms', { name: 'x'.repeat(70_000) })).status).toBe(413);
  });

  it('answers in JSON at an address that does not exist', async () => {
    const answer = await new Visitor().fetch('GET', '/api/nothing');
    expect([answer.status, await answer.json()]).toMatchObject([404, { error: { code: 'gone' } }]);
  });

  it('says that a part of an older Sang is gone, and lets nobody keep that answer', async () => {
    const answer = await new Visitor().fetch('GET', '/assets/HomePage-0ld.js');
    expect([answer.status, answer.headers.get('cache-control')]).toEqual([404, 'no-store']);
  });
});
