import { beforeEach, expect, it, vi } from 'vitest';
import { answer } from '../src/sw/answers.ts';
import { ANSWERS } from '../src/sw/names.ts';

/** As browsers have them: a cache that was deleted still takes what comes, for whoever holds it, and nobody finds it. */
class Shelf {
  readonly caches = new Map<string, Map<string, Response>>();
  open = async (name: string) => {
    const kept = this.caches.get(name) ?? new Map<string, Response>();
    this.caches.set(name, kept);
    return {
      put: async (url: string, response: Response) => void kept.set(url, response),
      match: async (url: string) => kept.get(url)?.clone(),
    };
  };
  delete = async (name: string) => this.caches.delete(name);
}

const HOME = 'https://sang.test/api/home';
let shelf: Shelf;
let reply: (response: Response) => void;
beforeEach(() => {
  shelf = new Shelf();
  vi.stubGlobal('caches', shelf);
  vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (reply = resolve)));
});
/** What is kept when all that the worker still had to do is done. */
async function ask(meanwhile: () => Promise<unknown> = async () => {}) {
  const work: Promise<unknown>[] = [];
  const given = answer(new Request(HOME), (more) => work.push(more));
  await meanwhile();
  reply(Response.json({ mine: true }));
  await given;
  await Promise.all(work);
  return shelf.caches.get(ANSWERS)?.has(HOME) ?? false;
}

it('keeps the last answer', async () => {
  expect(await ask()).toBe(true);
});

it('keeps nothing of an answer that comes after they signed out', async () => {
  await ask();
  expect(await ask(() => shelf.delete(ANSWERS))).toBe(false);
});
