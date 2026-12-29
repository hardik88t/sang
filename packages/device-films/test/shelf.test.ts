import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PIECE, total } from '../src/index.ts';
import { Device } from './device.ts';
import { byteAt, MB, settle } from './world.ts';

const DAY = 24 * 3600_000;
const me = { who: 'maya' };
let device: Device;
beforeEach(() => {
  device = new Device();
});
afterEach(() => {
  expect(device.lied).toBe(false);
});

/** Reads a film to its end as the service worker does, and says where it couldn't. */
function reader(key: string, from: number, to: number, version = 'v1') {
  const got = { at: from, passed: null as number | null, ended: false, wrong: false };
  const sink = {
    give: async (bytes: Uint8Array) => {
      for (let i = 0; i < bytes.length; i += 1021) if (bytes[i] !== byteAt(got.at + i)) got.wrong = true;
      got.at += bytes.length;
    },
    pass: (at: number) => {
      got.passed = at;
    },
  };
  void device.shelf.read({ key, version }, from, to, sink, new AbortController().signal).then(() => {
    got.ended = true;
  });
  return got;
}
const save = (key: string) => device.shelf.keep(key, me);

describe('a film that plays', () => {
  it('comes whole by itself, and plays again without its site [Q-386]', async () => {
    const site = device.film('one', 40 * MB);
    await device.on();
    const ready = device.play('tab', 'one');
    await device.until(() => device.see('one') !== undefined && site.asked.length > 0);
    await device.pass(2000);
    expect(await ready).toBeNull();
    await device.until(() => device.state('one') === 'done');
    expect(site.asked).toHaveLength(1);
    expect(device.see('one')).toMatchObject({ film: 'About one', size: 40 * MB, kept: false, playing: true });

    device.shelf.leave('tab');
    await device.pass(5000);
    device.off();
    site.fault = () => 'no-answer';
    await device.on();
    expect(await device.play('tab', 'one')).toBeNull();
    const read = reader('one', 0, 40 * MB);
    await device.until(() => read.ended);
    expect(read).toEqual({ at: 40 * MB, passed: null, ended: true, wrong: false });
    expect(site.asked).toHaveLength(1);
  });

  it('goes on where it was after the browser was killed, and lost at most a few seconds', async () => {
    const site = device.film('one', 200 * MB);
    await device.on();
    void device.play('tab', 'one');
    await device.pass(9000);
    const had = total(device.see('one')?.have ?? []);
    device.off();
    await device.on();
    const has = total(device.see('one')?.have ?? []);
    expect(device.state('one')).toBe('part');
    expect(had - has).toBeLessThanOrEqual(3 * site.speed);
    void device.play('tab', 'one');
    await device.until(() => device.state('one') === 'done');
    expect(site.asked.map(({ from }) => from)).toEqual([0, has]);
  });

  it('stops when nobody watches it any more, in any tab', async () => {
    const site = device.film('one', 200 * MB);
    await device.on();
    void device.play('tab', 'one');
    void device.play('other tab', 'one');
    await device.pass(3000);
    device.shelf.leave('tab');
    await device.pass(3000);
    expect(device.state('one')).toBe('saving');
    device.shelf.leave('other tab');
    await device.pass(1000);
    const { sent } = site.asked[0] ?? {};
    await device.pass(10_000);
    expect(site.asked).toMatchObject([{ sent }]);
    expect(device.state('one')).toBe('part');
  });

  it('says why when it can’t play from here', async () => {
    const site = device.film('one', 40 * MB);
    site.fault = () => 'whole';
    await device.on();
    // One that plays from its start is fine. This one was cut off, and its site sends only whole films.
    const first = device.play('tab', 'one');
    await device.pass(1000);
    expect(await first).toBeNull();
    device.film('two', 40 * MB).fault = () => ({ status: 403 });
    const second = device.play('tab', 'two');
    await device.pass(1000);
    expect(await second).toBe('refused');
    // Asked again, it's tried again.
    device.site('two').addresses = ['https://films.test/two'];
    (device.site('two') as { fault: unknown }).fault = () => undefined;
    const third = device.play('tab', 'two');
    await device.pass(1000);
    expect(await third).toBeNull();
  });

  it('asks the server for another address when the first ran out', async () => {
    const site = device.film('one', 40 * MB);
    await device.on();
    site.fault = ({ url }) => (url.endsWith('old/one') ? { status: 410 } : undefined);
    void device.play('tab', 'one', { url: 'https://films.test/old/one' });
    await device.until(() => device.state('one') === 'done');
    expect(site.asked.map(({ url }) => url)).toEqual(['https://films.test/old/one', 'https://films.test/one']);
  });

  it('starts over when the file behind it is another one', async () => {
    const site = device.film('one', 40 * MB);
    await device.on();
    void device.play('tab', 'one');
    await device.pass(2000);
    device.shelf.leave('tab');
    save('one');
    device.shelf.pause('one');
    await device.pass(3000);
    const [folder] = device.folders.keys();

    site.version = 'v2';
    const again = device.play('tab', 'one');
    await device.pass(2000);
    expect(await again).toBeNull();
    await device.pass(1000);
    expect([...device.folders.keys()]).not.toContain(folder);
    // It's still one that somebody downloaded, and paused.
    expect(device.see('one')).toMatchObject({ version: 'v2', kept: true, state: 'paused' });
    expect(device.shelf.films).toHaveLength(1);
    // An old page asks for the old one.
    const old = reader('one', 0, MB, 'v1');
    await settle();
    expect(old).toMatchObject({ passed: 0, ended: true });
  });

  it('tells the player to open it again when only its site knows that it changed', async () => {
    const site = device.film('one', 200 * MB);
    await device.on();
    void device.play('tab', 'one');
    await device.pass(3000);
    // A jump: the next answer is of another file.
    site.fault = (_, n) => (n === 2 ? { changed: 90 * MB } : undefined);
    const jump = reader('one', 100 * MB, 101 * MB);
    await device.until(() => jump.ended);
    expect(jump).toMatchObject({ at: 100 * MB, passed: 100 * MB });
    await device.pass(1000);
    expect(device.news).toMatchObject([{ key: 'one', why: 'changed', have: [] }]);
    const again = device.play('tab', 'one');
    await device.pass(1000);
    expect(await again).toBeNull();
    expect(device.see('one')).toMatchObject({ why: null, state: 'saving' });
  });

  it('isn’t started over for ever by a site with another tag for each answer', async () => {
    const site = device.film('one', 60 * MB);
    let n = 0;
    Object.defineProperty(site, 'etag', { get: () => `"${n++}"` });
    site.fault = (_, asked) => (asked % 2 ? { breaks: 9 * MB } : undefined);
    await device.on();
    save('one');
    await device.until(() => device.state('one') === 'done');
    expect(device.state('one')).toBe('done');
    expect(site.asked.length).toBeLessThan(8);
  });
});

describe('downloads', () => {
  it('come one after another, once nothing plays', async () => {
    for (const key of ['one', 'two', 'three']) device.film(key, 40 * MB);
    await device.on();
    void device.play('tab', 'one');
    save('three');
    save('two');
    await device.pass(1000);
    expect(['one', 'two', 'three'].map(device.state)).toEqual(['saving', 'waiting', 'waiting']);
    await device.until(() => device.state('one') === 'done');
    await device.pass(1000);
    expect(['two', 'three'].map(device.state)).toEqual(['waiting', 'saving']);
    await device.until(() => device.state('three') === 'done');
    await device.pass(1000);
    expect(device.state('two')).toBe('saving');
    await device.until(() => device.state('two') === 'done');
    expect(device.see('two')).toMatchObject({ film: 'About two', version: 'v1', kept: true });
    // Opened only when it's their turn, since each asks the server.
    expect(device.opened).toEqual(['three', 'two']);
    expect([...device.knew]).toEqual(['one', 'three', 'two']);
  });

  it('pause where they are, let the next one go, and carry on after it [Q-367]', async () => {
    const one = device.film('one', 100 * MB);
    device.film('two', 40 * MB);
    await device.on();
    save('one');
    save('two');
    await device.pass(3000);
    device.shelf.pause('one');
    await device.pass(1000);
    const had = total(device.see('one')?.have ?? []);
    expect(had).toBeGreaterThan(10 * MB);
    expect(device.state('one')).toBe('paused');
    await device.until(() => device.state('two') === 'done');
    await device.pass(60_000);
    expect(total(device.see('one')?.have ?? [])).toBe(had);
    save('one');
    await device.until(() => device.state('one') === 'done');
    expect(one.asked.map(({ from }) => from)).toEqual([0, had]);
  });

  it('are one download when paused and carried on before the film was known [Q-368]', async () => {
    const site = device.film('one', 40 * MB);
    await device.on();
    save('one');
    device.shelf.pause('one');
    save('one');
    save('one');
    await device.until(() => device.state('one') === 'done');
    expect(site.asked).toHaveLength(1);
    expect(device.shelf.films).toHaveLength(1);
  });

  it('stay as they were after a reload, and one that’s stopped is forgotten [Q-369]', async () => {
    for (const key of ['one', 'two', 'three']) device.film(key, 40 * MB);
    await device.on();
    for (const key of ['one', 'two', 'three']) save(key);
    await device.pass(2500);
    device.shelf.pause('one');
    await device.pass(500);
    await device.shelf.remove('three', 'maya');
    await device.pass(100);
    device.off();
    await device.on();
    await device.pass(1000);
    expect(['one', 'two', 'three'].map(device.state)).toEqual(['paused', 'saving', undefined]);
    await device.shelf.remove('one', 'maya');
    await device.shelf.remove('two', 'maya');
    await device.pass(1000);
    expect([device.shelf.films, device.used, device.rows.size, device.folders.size]).toEqual([[], 0, 0, 0]);
  });

  it('let the next one go when their site says no, or stays away', async () => {
    device.film('refused', 40 * MB).fault = () => ({ status: 403 });
    device.film('down', 40 * MB).fault = () => 'no-answer';
    device.film('fine', 40 * MB);
    await device.on();
    for (const key of ['refused', 'missing', 'down', 'fine']) save(key);
    await device.until(() => device.state('fine') === 'done');
    expect(device.see('refused')).toMatchObject({ state: 'failed', why: 'refused' });
    expect(device.see('missing')).toMatchObject({ state: 'failed', why: 'gone' });
    expect(device.see('down')).toMatchObject({ state: 'waiting', why: 'network' });
    // They're tried again by themselves, but not one that is gone.
    for (const key of ['refused', 'down']) (device.site(key) as { fault: unknown }).fault = () => undefined;
    await device.until(() => device.state('refused') === 'done' && device.state('down') === 'done', 2 * 3600_000);
    expect(['refused', 'down', 'missing'].map(device.state)).toEqual(['done', 'done', 'failed']);
  });

  it('go on at once when the connection is back', async () => {
    const site = device.film('one', 40 * MB);
    site.fault = () => 'no-answer';
    await device.on();
    save('one');
    await device.pass(5 * 60_000);
    site.fault = () => undefined;
    device.shelf.poke();
    await device.pass(1000);
    expect(device.state('one')).toBe('saving');
  });

  it('wait for Wi-Fi when they should, and then only what’s about to play comes', async () => {
    const one = device.film('one', 400 * MB);
    device.film('two', 40 * MB);
    await device.on({ tidy: true, sparing: true });
    save('two');
    void device.play('tab', 'one');
    await device.pass(60_000);
    expect(device.state('two')).toBe('waiting');
    expect(total(device.see('one')?.have ?? [])).toBeLessThan(80 * MB);
    await device.shelf.rule({ tidy: true, sparing: false });
    await device.until(() => device.state('two') === 'done');
    expect(['one', 'two'].map(device.state)).toEqual(['done', 'done']);
    expect(one.asked).toHaveLength(2);
  });

  it('belong to whoever asked, and stay for the others', async () => {
    device.film('one', 40 * MB);
    await device.on();
    save('one');
    await device.until(() => device.state('one') === 'done');
    device.shelf.keep('one', { who: 'ravi' });
    await device.shelf.remove('one', 'maya');
    expect(device.see('one')).toMatchObject({ who: ['ravi'], state: 'done' });
    await device.shelf.remove('one', 'ravi');
    expect(device.used).toBe(0);
  });
});

describe('what goes by itself', () => {
  const watch = async (key: string) => {
    void device.play('tab', key);
    await device.until(() => device.state(key) === 'done');
    device.shelf.leave('tab');
    await device.pass(1000);
  };

  it('is what nobody watched for 7 days, and never what someone downloaded [Q-398] [Q-399] [Q-404]', async () => {
    for (const key of ['old', 'kept', 'fresh', 'waiting', 'paused']) device.film(key, 10 * MB);
    await device.on();
    await watch('old');
    await watch('kept');
    save('kept');
    for (const key of ['paused', 'waiting']) {
      save(key);
      device.shelf.pause(key);
    }
    // Downloaded, and changed since.
    device.site('kept').version = 'v2';
    await watch('kept');
    await device.pass(4 * DAY);
    await watch('fresh');
    await device.pass(4 * DAY);
    expect(device.shelf.films.map(({ key }) => key).sort()).toEqual(['fresh', 'kept', 'paused', 'waiting']);
    await device.pass(8 * DAY);
    expect(device.shelf.films.map(({ key }) => key).sort()).toEqual(['kept', 'paused', 'waiting']);
    expect(device.used).toBe(10 * MB);
  });

  it('leaves what plays, and what was watched without a connection [Q-402] [Q-403]', async () => {
    device.film('one', 10 * MB);
    device.film('two', 10 * MB);
    await device.on();
    await watch('one');
    await watch('two');
    void device.play('tab', 'one');
    await device.pass(6 * DAY);
    device.site('two').fault = () => 'no-answer';
    await device.play('other', 'two');
    device.shelf.leave('other');
    await device.pass(6 * DAY);
    expect(device.shelf.films.map(({ key }) => key)).toEqual(['one', 'two']);
    device.shelf.leave('tab');
    await device.pass(8 * DAY);
    expect(device.shelf.films).toEqual([]);
  });

  it('stays when they don’t want that', async () => {
    device.film('one', 10 * MB);
    await device.on({ tidy: false, sparing: false });
    await watch('one');
    await device.pass(30 * DAY);
    expect(device.state('one')).toBe('done');
    await device.shelf.rule({ tidy: true, sparing: false });
    expect(device.state('one')).toBeUndefined();
  });

  it('is what’s partly here when the device is full, then the longest unwatched, and never a download', async () => {
    for (const key of ['part', 'older', 'newer', 'kept']) device.film(key, 20 * MB);
    device.film('big', 50 * MB);
    device.space = 100 * MB;
    await device.on();
    save('kept');
    await device.until(() => device.state('kept') === 'done');
    await watch('older');
    await watch('newer');
    void device.play('tab', 'part');
    await device.pass(1500);
    device.shelf.leave('tab');
    const went: string[] = [];
    void device.play('tab', 'big');
    await device.until(() => {
      const names = ['part', 'older', 'newer', 'kept'];
      for (const name of names) if (!device.see(name) && !went.includes(name)) went.push(name);
      return device.state('big') === 'done';
    });
    expect(device.state('big')).toBe('done');
    expect(went.slice(0, 2)).toEqual(['part', 'older']);
    expect(device.state('kept')).toBe('done');
  });

  it('takes nothing from a full device that has only downloads, and says so', async () => {
    device.film('one', 40 * MB);
    device.film('two', 40 * MB);
    device.space = 60 * MB;
    await device.on();
    save('one');
    save('two');
    await device.until(() => device.see('two')?.why === 'full');
    expect(device.state('one')).toBe('done');
    expect(device.see('two')).toMatchObject({ state: 'failed', kept: true });
    await device.shelf.remove('one', 'maya');
    await device.until(() => device.state('two') === 'done', DAY);
    expect(device.state('two')).toBe('done');
  });
});

it('survives a folder that was cleared behind its back', async () => {
  const site = device.film('one', 40 * MB);
  await device.on();
  void device.play('tab', 'one');
  await device.until(() => device.state('one') === 'done');
  device.shelf.leave('tab');
  await device.pass(1000);
  for (const { world } of device.folders.values()) {
    world.files.delete(1);
    world.whole.delete(1);
  }
  await device.play('tab', 'one');
  const read = reader('one', 0, 40 * MB);
  await device.until(() => read.ended);
  expect(read).toMatchObject({ at: 40 * MB, passed: null, wrong: false });
  expect(site.asked.slice(1)).toMatchObject([{ from: PIECE, to: 2 * PIECE }]);
  device.lied = false;
});

it('tells the pages at most four times a second', async () => {
  device.film('one', 100 * MB);
  await device.on();
  await device.pass(1000);
  device.told = 0;
  void device.play('tab', 'one');
  await device.pass(5000);
  expect(device.told).toBeLessThanOrEqual(20);
  expect(device.told).toBeGreaterThan(15);
  expect(device.news).toMatchObject([{ speed: expect.any(Number), playing: true }]);
});
