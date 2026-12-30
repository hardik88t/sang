import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Fail, Trouble } from '../src/failure.ts';
import { openLink, webAddress } from '../src/link.ts';
import { partsIn, pullLanes, pullThrough } from '../src/pull.ts';
import { siteOf } from '../src/site.ts';
import { Taker } from '../src/taker.ts';
import { bytesOf, type Film, type FilmSite, filmSite, hurried, sum, until } from './kit.ts';

const PART = 256 * 1024;
let site: FilmSite;
beforeAll(async () => {
  site = await filmSite();
});
afterAll(() => site.stop());
beforeEach(() => site.reset());

const never = () => new AbortController().signal;
const open = (path: string, answerMs = 2000) =>
  siteOf({ kind: 'link', url: site.url(path) }, { fetch, anywhere: true, answerMs });

function setUp(film: Partial<Film> & { size?: number } = {}) {
  const bytes = bytesOf(film.size ?? 10 * PART + 1234, 7);
  site.films.set('/film.mp4', { bytes, ...film });
  const got = new Map<number, Uint8Array>();
  const file = () => {
    const all = new Uint8Array([...got.values()].reduce((n, b) => n + b.length, 0));
    for (const [n, b] of got) all.set(b, (n - 1) * PART);
    return all;
  };
  const pull = {
    site: open('/film.mp4'),
    size: bytes.length,
    has: (n: number) => got.has(n),
    put: async (n: number, b: Uint8Array) => {
      got.set(n, b.slice());
    },
    signal: never(),
    // Any faster, and on a busy machine a good connection looks like one that crawls.
    clock: hurried(5),
    part: PART,
    stallMs: 4000,
  };
  return { bytes, got, file, pull };
}

describe('parts in lanes', () => {
  it('gets the whole file, several parts at once', async () => {
    const { bytes, file, pull } = setUp({ behave: () => ({ bytesPerMs: 20_000 }) });
    await pullLanes(pull);
    expect(sum(file())).toBe(sum(bytes));
    expect(site.busiest).toBeGreaterThan(2);
    expect(site.asked).toHaveLength(partsIn(bytes.length, PART));
  });

  it('asks only for the parts that are missing', async () => {
    const { bytes, got, file, pull } = setUp();
    for (const n of [1, 2, 5]) got.set(n, bytes.slice((n - 1) * PART, n * PART));
    await pullLanes(pull);
    expect(sum(file())).toBe(sum(bytes));
    expect(site.asked.map((a) => a.from / PART + 1).sort((a, b) => a - b)).toEqual([3, 4, 6, 7, 8, 9, 10, 11]);
  });

  it('asks again for a part whose connection drops, or goes silent [Q-187]', async () => {
    const { bytes, file, pull } = setUp({
      behave: (_, n) => (n === 2 ? { cutAfter: 70_000 } : n === 3 ? { silentAfter: 70_000 } : undefined),
    });
    await pullLanes({ ...pull, stallMs: 1000 });
    expect(sum(file())).toBe(sum(bytes));
    expect(site.asked).toHaveLength(partsIn(bytes.length, PART) + 2);
  });

  it('leaves a connection that crawls for a new one, but lets a slow site be slow [Q-268]', async () => {
    // The clock runs 50 times faster than the bytes, so 3 seconds are over in 60 ms.
    let crawled = 0;
    const { bytes, file, pull } = setUp({
      behave: (a) => (a.from === 4 * PART && crawled++ < 1 ? { bytesPerMs: 500 } : undefined),
    });
    await pullLanes({ ...pull, clock: hurried(50), lanes: 1 });
    expect(sum(file())).toBe(sum(bytes));
    expect(site.asked.filter((a) => a.from === 4 * PART)).toHaveLength(2);

    site.reset();
    const slow = setUp({ size: 3 * PART, behave: () => ({ bytesPerMs: 1500 }) });
    await pullLanes({ ...slow.pull, clock: hurried(50), lanes: 1 });
    expect(sum(slow.file())).toBe(sum(slow.bytes));
    expect(site.asked.length).toBeLessThanOrEqual(3 + 2); // only the first part has nothing to be compared with
  });

  it('goes on after a site sent the whole file for a part, once or for a while', async () => {
    const { bytes, file, pull } = setUp({ behave: (_, n) => ({ whole: n === 2 || (n > 5 && n < 14) }) });
    await pullLanes({ ...pull, clock: hurried(50) });
    expect(sum(file())).toBe(sum(bytes));
    expect(site.asked).toHaveLength(partsIn(bytes.length, PART) + 9);
  });

  it('asks more gently when the site says slow down [Q-269]', async () => {
    let refused = 0;
    const { bytes, file, pull } = setUp({
      behave: (_, n) => {
        if (n % 3 !== 0 || refused >= 6) return undefined;
        refused++;
        return { status: 429 };
      },
    });
    await pullLanes({ ...pull, clock: hurried(50) });
    expect(sum(file())).toBe(sum(bytes));
    expect(refused).toBeGreaterThan(3);
  });

  it('gives up for good when the link says no, and keeps what came', async () => {
    const { got, pull } = setUp({ behave: (a) => (a.from >= 6 * PART ? { status: 403 } : undefined) });
    await expect(pullLanes({ ...pull, lanes: 2 })).rejects.toMatchObject({ code: 'link_gone' });
    expect([...got.keys()].sort((a, b) => a - b).slice(0, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('gives up for now when nothing comes any more', async () => {
    const { pull } = setUp({ behave: () => ({ cutAfter: 0 }) });
    await expect(pullLanes(pull)).rejects.toBeInstanceOf(Trouble);
  });

  it('notices when the link gives another file', async () => {
    const { pull } = setUp();
    await expect(pullLanes({ ...pull, size: pull.size + 1 })).rejects.toMatchObject({ code: 'link_changed' });
  });

  it('stops at once when told to, and asks for nothing more', async () => {
    const stop = new AbortController();
    // Each part takes 5 seconds, so what ends sooner didn't wait for one.
    const { pull, got } = setUp({ behave: () => ({ bytesPerMs: 50 }) });
    let asks = 0;
    const counted: typeof pull.site = {
      ask: (...how) => {
        asks++;
        return pull.site.ask(...how);
      },
    };
    const began = performance.now();
    const going = pullLanes({ ...pull, site: counted, signal: stop.signal });
    await until(() => site.asked.length > 0);
    stop.abort();
    await expect(going).rejects.toBeInstanceOf(Trouble);
    expect(performance.now() - began).toBeLessThan(4000);
    expect(asks).toBeLessThanOrEqual(5); // one for each lane, and none after
    expect(got.size).toBe(0);
  });

  it('passes on a storage that keeps failing', async () => {
    const { pull } = setUp();
    await expect(
      pullLanes({
        ...pull,
        put: async () => {
          throw new Trouble('storage', 'no');
        },
      }),
    ).rejects.toMatchObject({ from: 'storage' });
  });
});

describe('one long request', () => {
  const through = async (setup: ReturnType<typeof setUp>, next = 1, size = setup.bytes.length) => {
    const answer = await setup.pull.site.ask((next - 1) * PART, null, setup.pull.signal);
    const taker = new Taker(answer.body, setup.pull.stallMs);
    if (answer.whole) await taker.skip((next - 1) * PART);
    return pullThrough({ ...setup.pull, size, taker, next });
  };

  it('reads to the end', async () => {
    const setup = setUp({ noRanges: true });
    expect(await through(setup)).toBe(setup.bytes.length);
    expect(sum(setup.file())).toBe(sum(setup.bytes));
    expect(site.asked).toHaveLength(1);
  });

  it('works out the size when the site never says it', async () => {
    const setup = setUp({ noRanges: true });
    expect(await through(setup, 1, 0)).toBe(setup.bytes.length);
    expect(sum(setup.file())).toBe(sum(setup.bytes));
    const even = setUp({ noRanges: true, size: 4 * PART });
    expect(await through(even, 1, 0)).toBe(4 * PART);
  });

  it('carries on from part 5, reading past what is here when the site starts over', async () => {
    const setup = setUp({ noRanges: true });
    for (const n of [1, 2, 3, 4]) setup.got.set(n, setup.bytes.slice((n - 1) * PART, n * PART));
    expect(await through(setup, 5)).toBe(setup.bytes.length);
    expect(sum(setup.file())).toBe(sum(setup.bytes));
  });

  it('never takes a dropped connection for the end', async () => {
    const setup = setUp({ behave: () => ({ cutAfter: 3 * PART }) });
    await expect(through(setup)).rejects.toBeInstanceOf(Trouble);
    expect(setup.got.size).toBeGreaterThan(0);
  });
});

describe('asking a site', () => {
  it('says why it can’t', async () => {
    const say = async (status: number) => {
      site.films.set('/x', { bytes: bytesOf(10), behave: () => ({ status }) });
      return open('/x')
        .ask(0, null, never())
        .then(
          () => null,
          (e: unknown) => (e instanceof Fail ? e.code : e instanceof Trouble ? (e.busy ? 'busy' : 'trouble') : e),
        );
    };
    expect(await say(404)).toBe('link_gone');
    expect(await say(401)).toBe('link_gone');
    expect(await say(429)).toBe('busy');
    expect(await say(503)).toBe('busy');
  });

  it('asks again when a site that sends parts sends the whole file, and says so when it goes on doing that', async () => {
    let wholes = 2;
    site.films.set('/x', { bytes: bytesOf(5000, 3), behave: () => ({ whole: wholes-- > 0 }) });
    const some = async (from: number, to: number | null) => {
      const { whole, body } = await open('/x').ask(from, to, never());
      return { whole, size: (await new Taker(body).take(9999)).length };
    };
    expect(await some(1000, 1999)).toEqual({ whole: false, size: 1000 });
    wholes = 2;
    expect(await some(1000, null)).toEqual({ whole: false, size: 4000 });
    wholes = 3;
    await expect(some(1000, 1999)).rejects.toMatchObject({ from: 'link', busy: true });
    // Whoever wants all of what's left can do with the whole file, and from the start nothing is wrong with it.
    wholes = 3;
    expect(await some(1000, null)).toEqual({ whole: true, size: 5000 });
    wholes = 1;
    expect(await some(0, null)).toEqual({ whole: true, size: 5000 });
  });

  it('tells Google’s limit from a file that isn’t shared', async () => {
    const drive = (status: number) =>
      siteOf(
        { kind: 'drive', id: 'a/b' },
        {
          fetch: async (url, init) => {
            expect(url).toBe('https://google.test/files/a%2Fb?alt=media&supportsAllDrives=true&key=k');
            expect(init?.headers?.Referer).toBe('https://sang.test/');
            return new Response('no', { status });
          },
          drive: { api: 'https://google.test', key: 'k', referer: 'https://sang.test/' },
        },
      ).ask(0, null, never());
    await expect(drive(403)).rejects.toMatchObject({ code: 'drive_limited' });
    await expect(drive(404)).rejects.toMatchObject({ code: 'drive_closed' });
  });

  it('reads one file out of a zip as if it had a link of its own', async () => {
    const bytes = bytesOf(5000, 3);
    site.films.set('/all.zip', { bytes });
    const entry = siteOf(
      {
        kind: 'entry',
        url: site.url('/all.zip'),
        start: 1000,
        film: { n: 0, name: 'a.mp4', size: 2000, packed: 2000, squeezed: false, at: 960 },
      },
      { fetch, anywhere: true },
    );
    const answer = await entry.ask(500, null, never());
    expect(answer.size).toBe(2000);
    expect(sum(await new Taker(answer.body).take(9999))).toBe(sum(bytes.slice(1500, 3000)));
  });

  it('opens websites, and nothing else', () => {
    expect(webAddress('https://films.example.com/a b.mp4?x=1')).toBe('https://films.example.com/a%20b.mp4?x=1');
    for (const bad of [
      'http://films.example.com/a',
      'file:///etc/passwd',
      'https://localhost/a',
      'https://10.0.0.1/a',
      'https://[::1]/a',
      'https://box.internal/a',
      'https://box.internal./a',
      'https://films.example.com:22/a',
      'https://me:pw@films.example.com/a',
      'nonsense',
    ]) {
      expect(() => webAddress(bad), bad).toThrow(Fail);
    }
  });

  it('goes where a link sends it, unless that’s no place for us', async () => {
    const asked: string[] = [];
    const sends = (to: Record<string, string>) => async (url: string) => {
      asked.push(url);
      return to[url] ? new Response(null, { status: 302, headers: { Location: to[url] } }) : new Response('film');
    };
    const first = 'https://films.example.com/a';
    const { res, url } = await openLink(
      sends({ [first]: '/b', 'https://films.example.com/b': '//cdn.example/c' }),
      first,
    );
    expect([url, await res.text()]).toEqual(['https://cdn.example/c', 'film']);
    asked.length = 0;
    for (const bad of ['http://films.example.com/b', 'https://10.0.0.1/', 'https://metadata.internal./', 'file:///etc'])
      await expect(openLink(sends({ [first]: bad }), first), bad).rejects.toBeInstanceOf(Fail);
    expect(new Set(asked)).toEqual(new Set([first]));
    asked.length = 0;
    await expect(openLink(sends({ [first]: first }), first)).rejects.toMatchObject({ code: 'link_gone' });
    expect(asked).toHaveLength(6);
  });
});
