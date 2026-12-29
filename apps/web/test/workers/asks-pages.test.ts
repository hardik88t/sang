import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/features/downloads/sites.ts', () => ({ addressOf: async () => 'https://films.test/a.mp4' }));

/** What the service worker asked pages for, and how they answer. */
let asked = 0;
let answers: (port: MessagePort) => void = () => {};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  asked = 0;
  vi.resetModules();
  vi.stubGlobal('self', {
    clients: {
      matchAll: async () => [
        {
          postMessage(_: unknown, [port]: [MessagePort]) {
            asked++;
            answers(port);
          },
        },
      ],
    },
  });
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response('film', { status: 206, headers: { 'content-range': 'bytes 0-3/4', 'content-length': '4' } }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const play = async (key: string) => {
  const { film } = await import('../../src/sw/film.ts');
  const answer = await film(new Request(`https://sang.test/film/${key}/1`, { headers: { range: 'bytes=0-' } }));
  return answer.text();
};

it('pages that say a film isn’t here are asked for the next one too', async () => {
  answers = (port) => port.postMessage({ no: true });
  expect(await play('one')).toBe('film');
  await vi.advanceTimersByTimeAsync(3000);
  expect(await play('two')).toBe('film');
  expect(asked).toBe(2);
});

it('pages that say nothing are left alone for a while', async () => {
  answers = () => {};
  const first = play('three');
  await vi.waitUntil(() => asked === 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await first).toBe('film');
  expect(await play('four')).toBe('film');
  expect(asked).toBe(1);
});
