import { env, exports } from 'cloudflare:workers';
import { BUCKET_HOST, type Reach } from '@sang/film-jobs';
import { aLook, audio } from '@sang/film-jobs/testing';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Converter } from '../src/kept/converter.ts';
import { HOURS } from '../src/kept/hours.ts';
import { pathOf, reset, Visitor } from './helpers.ts';
import { filmOf, Internet } from './internet.ts';
import { add, files, keep, MB, rows, withConverter } from './keeping.ts';

const { auth, films, kept, storage } = routes;
const LINK = 'https://films.example/harbour.mkv';
const STREAM = 'https://films.example/harbour.m3u8';
const MONTH = HOURS.month;

/** Starts as an MKV does. */
const mkv = filmOf(MB, 11);
mkv.set([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0, 0, 0, 0, 0, 0, 0x1f, 0x42, 0x82, 0x88]);
mkv.set(new TextEncoder().encode('matroska'), 15);
const mkvLook = aLook({ container: 'matroska,webm', audio: [audio('dts', 6), audio('ac3', 2, 1)] });

let net: Internet;
let ann: Visitor;
beforeEach(async () => {
  net = new Internet();
  net.zips.set(LINK, mkv);
  ann = await new Visitor().signIn('ann');
});
afterEach(async () => {
  HOURS.month = MONTH;
  vi.restoreAllMocks();
  await reset();
});

describe('a film that not every browser plays', () => {
  it('becomes one MP4, and the MKV goes [Q-175]', async () => {
    withConverter((box) => {
      box.look = mkvLook;
    });
    const key = await add(ann, LINK);
    expect(await keep(ann, key)).toMatchObject({ state: 'ready' });
    expect(await ann.call(films.open, { key })).toMatchObject({ mime: 'video/mp4', ready: 'as-is', length: 2400 });
    // The film as it came, a megabyte in one piece, is gone.
    await vi.waitFor(async () => {
      const sizes = (await env.FILMS?.list())?.objects.map(({ size }) => size) ?? [];
      expect(Math.max(...sizes)).toBeLessThan(MB);
      expect((await files()).filter((name) => name.startsWith('work/'))).toEqual([]);
    });
  });

  it('has the captions and chapters it came with, and a picture, for whoever may see the film', async () => {
    const caption = { codec: 'subrip', isDefault: false, forced: false, isText: true };
    withConverter((box) => {
      box.look = {
        ...mkvLook,
        captions: [
          { ...caption, n: 0, language: 'eng', title: null, isDefault: true },
          { ...caption, n: 1, language: 'fre', title: 'Pour tous' },
          { ...caption, n: 2, language: null, title: null },
        ],
        chapters: [{ at: 60, title: 'The harbour' }],
      };
    });
    const key = await add(ann, LINK);
    await keep(ann, key);
    const film = await vi.waitFor(async () => {
      const opened = await ann.call(films.open, { key });
      expect(opened.poster).not.toBeNull();
      return opened;
    });
    expect(film.chapters).toEqual([{ at: 60, title: 'The harbour' }]);
    expect(film.captions).toMatchObject([
      { label: 'English', language: 'en', chosen: true },
      { label: 'French, Pour tous', language: 'fr', chosen: false },
      { label: 'Captions 3', language: null, chosen: false },
    ]);
    const get = async (url = '') => new Visitor().fetch('GET', pathOf(url));
    const second = await get(film.captions[1]?.url);
    expect([second.status, second.headers.get('content-type')]).toEqual([200, 'text/vtt; charset=utf-8']);
    expect(await second.text()).toBe('WEBVTT 1');
    expect((await get(film.poster ?? '')).headers.get('content-type')).toBe('image/jpeg');
    // They end with what let this person see the film, as the film's own address does.
    await ann.call(auth.signOut, {});
    expect((await get(film.captions[1]?.url)).status).toBe(410);
  });

  it('makes one MP4 of a stream in pieces, only when someone asks [Q-174]', async () => {
    const text = (s: string) => new TextEncoder().encode(s);
    const piece = filmOf(188 * 200, 13);
    for (let i = 0; i < piece.length; i += 188) piece[i] = 0x47;
    net.zips.set(STREAM, text('#EXTM3U\n#EXTINF:6,\na.ts\n#EXTINF:6,\nb.ts\n#EXT-X-ENDLIST\n'));
    net.zips.set('https://films.example/a.ts', piece);
    net.zips.set('https://films.example/b.ts', piece);
    const key = await add(ann, STREAM);
    expect(await ann.call(films.open, { key, again: true })).toMatchObject({ kind: 'hls' });
    expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'never' });

    withConverter((box) => {
      box.look = aLook({ seconds: 12 });
    });
    expect(await ann.call(kept.get, { key })).toMatchObject({ state: 'none', why: null });
    await keep(ann, key);
    expect(await ann.call(films.open, { key })).toMatchObject({ kind: 'file', mime: 'video/mp4' });
  });

  it('stays as it came when this month’s time for converting is used up, and says so', async () => {
    HOURS.month = 100;
    await env.DB.prepare('INSERT INTO converter_time (month, seconds) VALUES (?, 100)')
      .bind(new Date().toISOString().slice(0, 7))
      .run();
    const boxes = withConverter();
    const key = await add(ann, LINK);
    expect(await keep(ann, key)).toMatchObject({ why: expect.stringContaining('used up this month') });
    expect(boxes.flatMap(({ starts }) => starts)).toEqual([]);
  });

  it('counts what it takes, and the admin sees how much of the month that is', async () => {
    const boss = await new Visitor().signIn('boss', 'admin');
    expect((await boss.call(storage.look, {})).converting).toBeNull();
    withConverter((box) => {
      box.look = mkvLook;
    });
    expect((await boss.call(storage.look, {})).converting).toEqual({ used: 0, limit: MONTH });
    await keep(ann, await add(ann, LINK));
    const [time] = await rows<{ seconds: number }>('SELECT seconds FROM converter_time');
    expect(time?.seconds).toBeGreaterThan(0);
    expect((await boss.call(storage.look, {})).converting?.used).toBe(time?.seconds);
  });
});

describe('what the converter reaches of the bucket', () => {
  const reach: Reach = { id: 'job', film: 'small', of: 'big' };
  const ask = (method: string, key: string, body?: string | Uint8Array<ArrayBuffer>) =>
    exports.ConverterBucket({ props: reach }).fetch(`http://${BUCKET_HOST}/${key}`, {
      method,
      ...(body === undefined ? {} : { body }),
    });

  it('reads and writes its own files', async () => {
    expect((await ask('PUT', 'work/job/1/00000', 'hello')).status).toBe(204);
    expect(await (await ask('GET', 'work/job/1/00000')).text()).toBe('hello');
    expect((await ask('PUT', 'films/small/job-2-film/00000', 'a film')).status).toBe(204);
    expect((await ask('DELETE', 'work/job/1/00000')).status).toBe(204);
    expect((await ask('GET', 'work/job/1/00000')).status).toBe(404);
    expect(await files()).toEqual(['films/small/job-2-film/00000']);
  });

  it('only reads the film it works on, and sees nothing of any other', async () => {
    for (const key of ['films/big/before-1-film/00000', 'films/small/before-1-film/00000', 'films/other/x/00000'])
      await env.FILMS?.put(key, 'a film');
    const before = await files();
    const says = async (method: string, key: string) =>
      (await ask(method, key, method === 'PUT' ? 'x' : undefined)).status;
    expect(await says('GET', 'films/big/before-1-film/00000')).toBe(200);
    expect(await says('GET', 'films/small/before-1-film/00000')).toBe(200);
    for (const key of ['films/big/before-1-film/00000', 'films/small/before-1-film/00000', 'films/other/x/00000'])
      expect([await says('PUT', key), await says('DELETE', key)]).toEqual([403, 403]);
    for (const key of ['films/other/x/00000', 'work/another/1/00000', 'work/job/..%2F..%2Ffilms/other/x/00000', ''])
      expect(await says('GET', key)).not.toBe(200);
    expect(await says('POST', 'work/job/1/00000')).toBe(405);
    expect(await files()).toEqual(before);
  });

  it('gives a part of an object, for films of gigabytes in one', async () => {
    await env.FILMS?.put('films/big/film-2.mp4', 'a long film');
    const part = (range: string) =>
      exports
        .ConverterBucket({ props: reach })
        .fetch(`http://${BUCKET_HOST}/films/big/film-2.mp4`, { headers: { range } });
    const some = await part('bytes=2-5');
    expect([some.status, some.headers.get('content-range'), await some.text()]).toEqual([206, 'bytes 2-5/11', 'long']);
    const end = await part('bytes=7-99');
    expect([end.headers.get('content-range'), await end.text()]).toEqual(['bytes 7-10/11', 'film']);
  });

  it('takes nothing bigger than two parts of a film', async () => {
    expect((await ask('PUT', 'work/job/1/00000', new Uint8Array(16 * MB + 1))).status).toBe(413);
    expect(await files()).toEqual([]);
  });
});

/** What Cloudflare gives an object with a container beside it. */
class StandInContainer {
  running = false;
  images = { converter: 'an image' };
  log: string[] = [];
  started: ContainerStartResources[] = [];
  health = (): Response => new Response('ok');

  start({ instance, enableInternet }: ContainerStartupOptions & { instance?: ContainerStartResources }) {
    if (enableInternet !== false) throw new Error('It would reach the internet');
    this.running = true;
    if (instance) this.started.push(instance);
    this.log.push('start');
  }
  monitor = () => new Promise<void>(() => {});
  async destroy() {
    this.running = false;
    this.log.push('stop');
  }
  async setInactivityTimeout() {
    this.log.push('go on');
  }
  async interceptOutboundHttp(host: string) {
    this.log.push(host);
  }
  getTcpPort = () => ({ fetch: async () => this.health() });
}

describe('the container', () => {
  const kv = new Map<string, unknown>();
  const store = {
    get: async (key: string) => kv.get(key),
    put: async (key: string, value: unknown) => void kv.set(key, value),
  } as unknown as Pick<DurableObjectStorage, 'get' | 'put'>;
  const boxOf = (container: StandInContainer) =>
    new Converter(container as unknown as Container, store, async () => ({}) as Fetcher);
  beforeEach(() => kv.clear());

  it('starts once, without the internet, and reaches the bucket before it’s asked anything', async () => {
    const container = new StandInContainer();
    const box = boxOf(container);
    await box.up('small');
    await box.up('small');
    expect(container.log).toEqual(['start', BUCKET_HOST, 'go on']);
    expect(container.started).toEqual([{ vcpu: 1, memoryMib: 1024, diskMb: 4000 }]);
  });

  it('is replaced by a bigger one when more is asked, never by a smaller one', async () => {
    const container = new StandInContainer();
    const box = boxOf(container);
    await box.up('less');
    await box.up('small');
    expect(container.started).toHaveLength(1);
    await box.up('large');
    expect(container.log.filter((what) => what !== BUCKET_HOST && what !== 'go on')).toEqual([
      'start',
      'stop',
      'start',
    ]);
    expect(Math.max(...container.started.map(({ vcpu }) => vcpu ?? 0))).toBe(8);
  });

  it('goes on with the one it had after its object started again', async () => {
    const container = new StandInContainer();
    await boxOf(container).up('large');
    container.log.length = 0;
    await boxOf(container).up('large');
    expect(container.log).toEqual([BUCKET_HOST, 'go on']);
  });

  it('waits until it answers, and says what it last said when it stops instead', async () => {
    const container = new StandInContainer();
    let asked = 0;
    container.health = () => {
      if (++asked < 3) throw new Error('nobody listens there');
      return new Response('ok');
    };
    await boxOf(container).up('small');
    expect(asked).toBe(3);

    await container.destroy();
    container.health = () => {
      container.running = false;
      return new Response('not yet', { status: 503 });
    };
    await expect(boxOf(container).up('small')).rejects.toThrow('it answered 503');
  });
});
