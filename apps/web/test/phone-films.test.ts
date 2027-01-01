import type { PhoneFilm } from '@sang/bridge';
import type { NativeFilms } from '@sang/bridge/web';
import { Trouble } from '@sang/device-films';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Beside } from '../src/features/downloads/extras.ts';
import type { FilmInfo } from '../src/features/downloads/keeper.ts';
import { phoneKeeper } from '../src/features/downloads/phone.ts';

/** The app: it keeps what it's given, and says what became of it when a test tells it to. */
class App implements NativeFilms {
  readonly films = new Map<string, PhoneFilm>();
  readonly did: string[] = [];
  #tell: (film: PhoneFilm) => void = () => {};
  save: NativeFilms['save'] = async ({ key, version, title, url, wifiOnly }) => {
    // It takes films only from the web: core/films/Http.kt.
    if (!url.startsWith('https://')) throw new Error('bad-request');
    this.did.push(`save ${key} ${version} ${url}${wifiOnly ? ' over Wi-Fi' : ''}`);
    const now = { key, version, title, state: 'saving' as const, have: 0, size: 100, ranges: [] };
    this.films.set(key, now);
    return now;
  };
  pause: NativeFilms['pause'] = async ({ key }) => {
    this.did.push(`pause ${key}`);
    return this.says(key, { state: 'paused' });
  };
  resume: NativeFilms['resume'] = async ({ key }) => {
    this.did.push(`resume ${key}`);
    return this.says(key, { state: 'saving' });
  };
  remove: NativeFilms['remove'] = async ({ key, version }) => {
    this.did.push(`remove ${key} ${version}`);
    this.films.delete(key);
  };
  list: NativeFilms['list'] = async () => ({ films: [...this.films.values()], free: 5e9 });
  open: NativeFilms['open'] = async ({ key, version }) => {
    if (this.films.get(key)?.version !== version) throw new Error('gone');
    return `http://127.0.0.1/${key}`;
  };
  toGallery: NativeFilms['toGallery'] = async () => 'Movies/Sang';
  onChange: NativeFilms['onChange'] = (listener) => {
    this.#tell = listener;
    return () => {};
  };
  says(key: string, change: Partial<PhoneFilm>): PhoneFilm {
    const old = this.films.get(key);
    if (!old) throw new Error(`No ${key}`);
    const film = { ...old, ...change };
    this.films.set(key, film);
    this.#tell(film);
    return film;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve));
const infoOf = (key: string, own: FilmInfo['own'] = {}) =>
  ({ key, title: `About ${key}`, size: 100, mime: 'video/mp4', captions: [], own }) as unknown as FilmInfo;
const DAY = 24 * 3600_000;
let app: App;
let versions: Record<string, string>;
/** What was asked to be kept beside the films' own files. */
let beside: string[];
let soundsCome: boolean;
let asked: string[];
const asks = {
  open: async (key: string) => {
    asked.push(`open ${key}`);
    const version = versions[key];
    if (!version) throw new Trouble('gone');
    return { version, film: infoOf(key), url: `https://films.test/${key}` };
  },
  address: async ({ key }: { key: string }) => {
    asked.push(`address ${key}`);
    return `https://films.test/${key}/again`;
  },
  why: (error: unknown) => (error instanceof Trouble ? error.why : 'network'),
  keepExtras: async ({ id, who }: Beside, sounds: boolean) => {
    beside.push(sounds ? `${id} with sounds of ${who.join(' and ')}` : id);
    return !sounds || soundsCome;
  },
  dropExtras: async (id: string) => void beside.push(`no ${id}`),
};
const open = (rules = { tidy: true, wifiOnly: false }) => phoneKeeper(app, asks, rules);
const watch = (keeper: ReturnType<typeof open>, key: string, version = 'v1') =>
  keeper.play({ key, version, film: infoOf(key), url: `https://films.test/${key}`, room: null, who: 'maya' }, 3000);
const states = (keeper: ReturnType<typeof open>) =>
  Object.fromEntries((keeper.films.get() ?? []).map(({ key, state }) => [key, state]));

beforeEach(() => {
  beside = [];
  soundsCome = true;
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => void kept.set(name, value),
  });
  app = new App();
  versions = { one: 'v1', two: 'v1' };
  asked = [];
});

describe('films the app keeps', () => {
  it('play from the phone, and half of one is only fetched on for who downloaded it', async () => {
    const films = open();
    const playing = await watch(films, 'one');
    expect(playing?.url).toBe('http://127.0.0.1/one');
    app.says('one', { ranges: [[0, 40]], have: 40 });
    expect(films.films.get()).toMatchObject([
      { state: 'saving', have: [[0, 40]], size: 100, who: ['maya'], playing: true },
    ]);
    playing?.leave();
    await settle();
    expect(app.did).toEqual(['save one v1 https://films.test/one', 'pause one']);
    expect(states(films)).toEqual({ one: 'part' });

    films.keep({ key: 'one', film: null, room: null, who: 'maya' });
    await settle();
    expect(app.did.at(-1)).toBe('resume one');
    (await watch(films, 'one'))?.leave();
    await settle();
    expect(app.did.at(-1)).toBe('save one v1 https://films.test/one');
  });

  it('play without a connection too, when nobody can say where they come from', async () => {
    const online = open();
    (await watch(online, 'one'))?.leave();
    app.says('one', { state: 'done', ranges: [[0, 100]], have: 100 });
    const films = open();
    const offline = (key: string) =>
      films.play({ key, version: 'v1', film: infoOf(key), url: '', room: null, who: 'maya' }, 3000);
    expect((await offline('one'))?.url).toBe('http://127.0.0.1/one');
    expect(await offline('two')).toBeNull();
  });

  it('are asked for with what Settings says, and say why when they can’t come', async () => {
    const films = open({ tidy: true, wifiOnly: true });
    films.keep({ key: 'one', film: null, room: null, who: 'maya' });
    films.keep({ key: 'missing', film: null, room: null, who: 'maya' });
    await settle();
    expect(app.did).toEqual(['save one v1 https://films.test/one over Wi-Fi']);
    app.says('one', { state: 'failed', why: 'no-space' });
    expect(films.films.get()).toMatchObject([
      { key: 'one', state: 'failed', why: 'full', kept: true },
      { key: 'missing', state: 'failed', why: 'gone', kept: true },
    ]);
  });

  it('get another address when theirs ran out, once', async () => {
    const films = open();
    await watch(films, 'one');
    app.says('one', { state: 'failed', why: 'expired' });
    await settle();
    expect(app.did.at(-1)).toBe('save one v1 https://films.test/one/again');
    app.says('one', { state: 'failed', why: 'expired' });
    await settle();
    expect(asked).toEqual(['address one']);
    expect(films.films.get()).toMatchObject([{ state: 'failed', why: 'refused' }]);
  });

  it('stay each person’s own on a shared phone, and playable when a list asks to keep them', async () => {
    const films = open();
    const url = 'https://films.test/one';
    const own = (at: number, title = `Left at ${at}`) => ({ title, at, audio: [] });
    const play = (who: string, at: number) =>
      films.play({ key: 'one', version: 'v1', film: infoOf('one', { [who]: own(at) }), url, room: null, who }, 3000);
    await play('maya', 5);
    await play('leo', 9);
    await play('maya', 7);
    app.says('one', { state: 'done' });
    const list = { length: 60, poster: null, own: { leo: { title: 'Leo’s own' } } };
    films.keep({ key: 'one', film: list, room: null, who: 'leo' });
    await settle();
    expect(films.films.get()).toMatchObject([
      { kept: true, film: { own: { maya: own(7), leo: own(9, 'Leo’s own') } } },
    ]);
    await films.remove('one', 'maya');
    expect(films.films.get()?.[0]?.film?.own).toEqual({ leo: own(9, 'Leo’s own') });
  });

  it('have their captions beside them, and their sound tracks once someone downloaded all of it', async () => {
    const films = open();
    await watch(films, 'one');
    app.says('one', { state: 'done' });
    expect(beside).toEqual(['one', 'one']);
    films.keep({ key: 'one', film: null, room: null, who: 'maya' });
    await settle();
    films.keep({ key: 'one', film: null, room: null, who: 'leo' });
    await settle();
    expect(beside.at(-1)).toBe('one with sounds of maya and leo');
    await films.remove('one', 'maya');
    expect(beside.at(-1)).toBe('one with sounds of leo');
    await films.remove('one', 'leo');
    expect(beside.at(-1)).toBe('no one');
  });

  it('get new addresses for the sound tracks when the old ones ran out while Sang was closed', async () => {
    const films = open();
    films.keep({ key: 'one', film: null, room: null, who: 'maya' });
    await settle();
    app.films.set('one', { ...(app.films.get('one') as PhoneFilm), state: 'done' });
    asked = [];
    soundsCome = false;
    open().start();
    await settle();
    expect(beside.slice(-2)).toEqual(['one with sounds of maya', 'one with sounds of maya']);
    expect(asked).toEqual(['open one']);
  });

  it('make place for a new version of themselves', async () => {
    const films = open();
    await watch(films, 'one');
    await watch(films, 'one', 'v2');
    expect(app.did).toEqual([
      'save one v1 https://films.test/one',
      'remove one v1',
      'save one v2 https://films.test/one',
    ]);
    expect(films.films.get()).toMatchObject([{ key: 'one', version: 'v2' }]);
  });

  it('are known again after the app was closed, by whose they are', async () => {
    await watch(open(), 'one');
    app.says('one', { state: 'done', ranges: [[0, 100]], have: 100 });
    const films = open();
    films.start();
    await settle();
    expect(films.films.get()).toMatchObject([
      { key: 'one', state: 'done', who: ['maya'], film: { title: 'About one' } },
    ]);
    films.keep({ key: 'one', film: null, room: null, who: 'ravi' });
    await films.remove('one', 'maya');
    expect(films.films.get()).toMatchObject([{ key: 'one', who: ['ravi'] }]);
    await films.remove('one', 'ravi');
    expect([films.films.get(), app.films.size]).toEqual([[], 0]);
  });

  it('become a file in the gallery once they’re whole, and say how much more fits', async () => {
    const films = open();
    await watch(films, 'one');
    expect(await films.toFile('one', 'Harbour')).toBeNull();
    app.says('one', { state: 'done', ranges: [[0, 100]], have: 100 });
    expect(await films.toFile('one', 'Harbour')).toBe('“Harbour” is in Movies/Sang');
    expect(await films.free()).toBe(5e9);
  });

  it('go after 7 days without a look, unless someone downloaded them [Q-398]', async () => {
    const films = open();
    (await watch(films, 'one'))?.leave();
    films.keep({ key: 'two', film: null, room: null, who: 'maya' });
    await settle();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * DAY);
    const later = open();
    later.start();
    await settle();
    expect(states(later)).toEqual({ two: 'saving' });
    vi.restoreAllMocks();
  });

  it('that didn’t fit go on once there’s space, if they play or were downloaded', async () => {
    const films = open();
    await watch(films, 'plays');
    (await watch(films, 'watched'))?.leave();
    films.keep({ key: 'kept', film: null, room: null, who: 'maya' });
    await settle();
    for (const key of ['plays', 'watched', 'kept']) app.says(key, { state: 'failed', why: 'no-space' });
    app.did.length = 0;
    films.poke();
    await settle();
    expect(app.did).toEqual(['resume plays', 'resume kept']);
  });
});
