import { routes } from '@sang/protocol';
import { afterEach, expect, it, vi } from 'vitest';
import { api, sentence } from '../src/app/api.ts';

const answers = (body: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status }));
const failure = () => api(routes.library.home, {}).then(String, (error: unknown) => error);
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['a hotel’s sign-in page', '<!doctype html><title>Welcome to our Wi-Fi</title>', 200],
  ['a proxy that gave up', 'Bad gateway', 502],
  ['nothing at all', '', 200],
])('%s in place of Sang’s answer is an outage, and never an empty page [Q-437]', async (_, body, status) => {
  answers(body, status);
  expect(await failure()).toMatchObject({ code: 'offline', message: expect.stringMatching(/can’t be reached/) });
});

it('a change outlives its page, but not one so long that the browser would refuse it', async () => {
  const sent = vi.fn(async (_address: string, _how: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', sent);
  await api(routes.library.home, {});
  await api(routes.rooms.change, { id: 'monsoon', name: 'Monsoon night' });
  await api(routes.library.add, {
    links: Array.from({ length: 900 }, (_, n) => `https://films.test/evening/${n}.mp4`),
  });
  expect(sent.mock.calls.map(([, how]) => how.keepalive)).toEqual([false, true, false]);
});

it('what Sang says went wrong is said in its own words, and anything else in ours', async () => {
  answers(JSON.stringify({ error: { code: 'slow_down', text: 'Wait a minute', wait: 60 } }), 429);
  const error = await failure();
  expect(error).toMatchObject({ code: 'slow_down', wait: 60 });
  expect(sentence(error)).toBe('Wait a minute');
  expect(sentence(new TypeError('x is not a function'))).toBe('That didn’t work. Try again');
});
