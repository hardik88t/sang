import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Device } from './device.ts';
import { MB } from './world.ts';

const DAY = 24 * 3600_000;
let device: Device;
beforeEach(() => {
  device = new Device();
});
afterEach(() => {
  expect(device.lied).toBe(false);
});
const save = (key: string) => device.shelf.keep(key, { who: 'maya' });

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

  it('once someone made space, the film that plays comes whole after all', async () => {
    device.film('kept', 60 * MB);
    device.film('big', 80 * MB);
    device.space = 100 * MB;
    await device.on();
    save('kept');
    await device.until(() => device.state('kept') === 'done');
    void device.play('tab', 'big');
    await device.until(() => device.see('big')?.tight === true);
    await device.pass(60_000);
    expect(device.state('big')).not.toBe('done');
    await device.shelf.remove('kept', 'maya');
    device.shelf.poke();
    await device.until(() => device.state('big') === 'done');
    expect(device.see('big')).toMatchObject({ state: 'done', tight: false });
  });
});
