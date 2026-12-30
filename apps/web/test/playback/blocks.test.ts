import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from '../../src/features/playback/player/pieces/blocks.ts';
import { NoFile } from '../../src/features/playback/player/pieces/no-file.ts';

const KB = 1024;
const BLOCK = 256 * KB;
const film = Uint8Array.from({ length: 5_000 * KB + 7 }, (_, i) => (i * 31 + (i >> 9)) & 255);

type Trouble = 'silent' | 'cut' | 'empty' | 'whole' | 'lost' | number;
/** A site with the film on it. `trouble`: what goes wrong with the nth request. */
function site({
  says = true,
  shut = false,
  trouble = () => undefined,
}: {
  says?: boolean;
  /** Only a player may read here, no page. */
  shut?: boolean;
  trouble?: (n: number) => Trouble | undefined;
} = {}) {
  const asked: [from: number, to: number | null][] = [];
  const givenUp: number[] = [];
  const heads: boolean[] = [];
  const get = async (_: string, init: RequestInit) => {
    if (init.mode === 'no-cors') {
      const there = trouble(asked.length) !== 'lost';
      heads.push(there);
      if (!there) throw new TypeError('Failed to fetch');
      return Object.defineProperty(new Response(null), 'type', { value: 'opaque' });
    }
    const [, from = '0', to] = /bytes=(\d+)-(\d*)/.exec(new Headers(init.headers).get('Range') ?? '') ?? [];
    const wrong = trouble(asked.length);
    asked.push([Number(from), to ? Number(to) : null]);
    init.signal?.addEventListener('abort', () => givenUp.push(Number(from)));
    if (shut || wrong === 'lost') throw new TypeError('Failed to fetch');
    if (typeof wrong === 'number') return new Response('No', { status: wrong });
    if (wrong === 'whole') return new Response(film);
    const part = film.slice(Number(from), to ? Number(to) + 1 : film.length);
    const headers = {
      'Content-Length': String(part.length),
      ...(says ? { 'Content-Range': `bytes ${from}-${to}/${film.length}` } : {}),
    };
    if (wrong === 'empty') return new Response(new Uint8Array(0), { status: 206, headers });
    if (!wrong) return new Response(part, { status: 206, headers });
    const body = new ReadableStream<Uint8Array>({
      start(to) {
        to.enqueue(part.slice(0, 100 * KB));
        if (wrong === 'cut') setTimeout(() => to.error(new TypeError('network')), 20);
        init.signal?.addEventListener('abort', () => to.error(new DOMException('', 'AbortError')));
      },
    });
    return new Response(body, { status: 206, headers });
  };
  return { asked, heads, givenUp, get };
}
let nth = 0;
const open = (at: ReturnType<typeof site>, url = `https://films.example/${nth++}`) => readFile(url, at.get);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 }));
afterEach(() => void vi.useRealTimers());

describe('reading a film’s file', () => {
  it('gives the bytes that were asked for, also over the edges of what it fetches', async () => {
    const file = open(site());
    expect(await file.size()).toBe(film.length);
    for (const [from, to] of [
      [0, 10],
      [BLOCK - 3, BLOCK + 3],
      [100, 3 * BLOCK + 9],
      [film.length - 20, film.length],
    ] as const)
      expect(same(await file.read(from, to), film.subarray(from, to))).toBe(true);
  });

  it('fetches each part once when two read it side by side', async () => {
    const at = site();
    const url = 'https://films.example/both';
    const [picture, sound] = [open(at, url), open(at, url)];
    await picture.size();
    for (let i = 0; i < film.length; i += 40 * KB) {
      const [a, b] = [i, Math.min(film.length, i + 40 * KB)];
      const [one, two] = await Promise.all([picture.read(a, b), sound.read(a, b)]);
      expect(same(one, two)).toBe(true);
      expect(same(one, film.subarray(a, b))).toBe(true);
    }
    const parts = at.asked.toSorted(([a], [b]) => a - b);
    for (const [i, [from]] of parts.entries()) expect(from).toBe(i ? (parts[i - 1]?.[1] ?? 0) + 1 : 0);
  });

  it('keeps what was read for whoever comes next, and lets go of it after a while', async () => {
    const at = site();
    const url = 'https://films.example/next';
    const first = open(at, url);
    await first.read(0, 100);
    first.leave();
    await open(at, url).read(0, 100);
    expect(at.asked.filter(([from]) => from === 0)).toHaveLength(1);
    const last = open(at, url);
    last.leave();
    last.leave(); // twice is as good as once
    await vi.advanceTimersByTimeAsync(30_000);
    await open(at, url).read(0, 100);
    expect(at.asked.filter(([from]) => from === 0)).toHaveLength(1); // the second reader never left
  });

  it('finds the size on a site that doesn’t let a page read which part it sent', async () => {
    const file = open(site({ says: false }));
    expect(await file.size()).toBe(film.length);
    expect(same(await file.read(film.length - 9, film.length), film.subarray(-9))).toBe(true);
  });

  it.each(['cut', 'silent', 'empty', 503] as const)(
    'goes on where it was after an answer that was %s',
    async (wrong) => {
      const at = site({ trouble: (n) => (n === 1 ? wrong : undefined) });
      const file = open(at);
      await file.size();
      const read = file.read(BLOCK, 3 * BLOCK);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(same(await read, film.subarray(BLOCK, 3 * BLOCK))).toBe(true);
      if (wrong === 'cut' || wrong === 'silent') expect(at.asked.map(([from]) => from)).toContain(BLOCK + 100 * KB);
    },
  );

  it('says so when the film is gone, and doesn’t ask twice', async () => {
    const at = site({ trouble: () => 404 });
    await expect(open(at).size()).rejects.toEqual(new NoFile(404));
    expect(at.asked).toHaveLength(1);
  });

  it('doesn’t keep asking a site that lets only players in', async () => {
    const at = site({ shut: true });
    const size = open(at)
      .size()
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await size).toEqual(new NoFile(0));
    expect([at.asked.length, at.heads]).toEqual([2, [true]]);
  });

  it('keeps asking while the line is down', async () => {
    const at = site({ trouble: (n) => (n < 4 ? 'lost' : undefined) });
    const size = open(at).size();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await size).toBe(film.length);
    expect(at.heads).toEqual([false, false, false, true]); // it came back just before the last time
  });

  it('says so when the site only sends the whole film', async () => {
    await expect(open(site({ trouble: () => 'whole' })).size()).rejects.toThrow('doesn’t give parts');
  });

  it('gives up when nothing helps, and asks again when it’s read again', async () => {
    let down = false;
    const at = site({ trouble: () => (down ? 503 : undefined) });
    const file = open(at);
    await file.size();
    down = true;
    const read = file.read(4 * BLOCK, 5 * BLOCK).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await read).toEqual(new NoFile(503));
    down = false;
    expect(same(await file.read(4 * BLOCK, 5 * BLOCK), film.subarray(4 * BLOCK, 5 * BLOCK))).toBe(true);
  });

  it('asks for nothing more once nobody wants it, also when it was about to', async () => {
    const at = site({ trouble: (n) => (n ? 503 : undefined) });
    const file = open(at);
    await file.size();
    const read = file.read(4 * BLOCK, 5 * BLOCK).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    file.leave(); // it's let go of ten seconds later, between the fourth time and the fifth
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await read).toBeInstanceOf(NoFile);
    expect(at.asked).toHaveLength(1 + 4);
  });

  it('asks for what comes next once what it is getting is nearly here, not beside it', async () => {
    const at = site({ trouble: (n) => (n === 1 ? 'cut' : undefined) });
    const file = open(at);
    await file.size();
    const reads = [4, 5, 6, 7].map((i) => file.read(i * BLOCK, (i + 1) * BLOCK));
    await vi.advanceTimersByTimeAsync(0);
    expect(at.asked.slice(1)).toEqual([[4 * BLOCK, 12 * BLOCK - 1]]);
    await vi.advanceTimersByTimeAsync(2_000);
    await Promise.all(reads);
    expect(at.asked.at(-1)?.[0]).toBe(12 * BLOCK);
  });

  describe('when the player goes to another place', () => {
    it('gives up what it was fetching, and can come back to it', async () => {
      const at = site({ trouble: (n) => (n === 1 ? 'silent' : undefined) });
      const file = open(at);
      await file.size();
      const old = file.read(4 * BLOCK, 5 * BLOCK).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(0);
      file.elsewhere();
      expect(await old).toBeInstanceOf(NoFile);
      expect(at.givenUp).toEqual([4 * BLOCK]);
      for (const i of [14, 4])
        expect(same(await file.read(i * BLOCK, (i + 1) * BLOCK), film.subarray(i * BLOCK, (i + 1) * BLOCK))).toBe(true);
    });

    it('goes on fetching what someone else waits for', async () => {
      const at = site();
      const url = 'https://films.example/elsewhere';
      const [picture, sound] = [open(at, url), open(at, url)];
      const size = sound.size();
      picture.elsewhere();
      expect(await size).toBe(film.length);
      const [one, two] = [picture, sound].map((file) => file.read(4 * BLOCK, 5 * BLOCK));
      picture.elsewhere();
      await expect(one).rejects.toBeInstanceOf(NoFile);
      expect(same((await two) as Uint8Array, film.subarray(4 * BLOCK, 5 * BLOCK))).toBe(true);
      expect(at.givenUp).toEqual([]);
    });
  });
});
