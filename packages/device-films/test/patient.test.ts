import { describe, expect, it } from 'vitest';
import { total } from '../src/index.ts';
import { Device } from './device.ts';
import { MB, Player, World } from './world.ts';

const SIZE = 200 * MB;

describe('a disk that doesn’t answer', () => {
  it('while a film comes: the player goes on at its site, and saving goes on once it answers', async () => {
    const world = new World(SIZE);
    const loader = world.loader();
    loader.start('whole');
    await world.pass(3000);
    const had = total(loader.known.have);
    world.hangs = true;
    // What's here can't be read either.
    const [here, coming] = [new Player(loader, 0, SIZE), new Player(loader, 100 * MB, SIZE)];
    await world.pass(6000, () => here.passed !== null);
    expect(here.passed).toBe(0);
    await world.pass(12_000, () => coming.passed !== null);
    expect(coming.passed).toBe(100 * MB);
    expect(loader.why).toBe('disk');
    // The next one doesn't wait to find that out again.
    const next = new Player(loader, 10 * MB, SIZE);
    await world.pass(50);
    expect(next.passed).toBe(10 * MB);
    expect(total(loader.known.have)).toBe(had);

    world.hangs = false;
    await world.pass(60_000, () => loader.done);
    expect(loader.done).toBe(true);
    expect(world.wrong(loader.known.have)).toBeNull();
  });

  it('is given the time it needs when the phone slept in between', async () => {
    const world = new World(SIZE);
    const loader = world.loader();
    loader.start('whole');
    await world.pass(3000);
    world.hangs = true;
    const player = new Player(loader, 0, SIZE);
    world.timers.sleep(3600_000);
    await world.pass(1000);
    expect(player.passed).toBeNull();
    await world.pass(5000);
    expect(player.passed).toBe(0);
  });

  it('for one film holds no other up: the next one comes, and is written down', async () => {
    const device = new Device();
    device.film('one', SIZE);
    device.film('two', 40 * MB);
    await device.on();
    void device.shelf.keep('one', { who: 'maya' });
    void device.shelf.keep('two', { who: 'maya' });
    await device.pass(3000);
    const [folder] = device.folders.values();
    if (folder) folder.world.hangs = true;
    await device.until(() => device.state('two') === 'done', 60_000);
    expect(device.state('two')).toBe('done');
    expect(device.see('one')).toMatchObject({ state: 'failed', why: 'disk' });
    await device.pass(20_000);
    expect([...device.rows.values()].find(({ key }) => key === 'two')?.have).toEqual([[0, 40 * MB]]);
    // Deleting it doesn't hang either.
    let isGone = false;
    void device.shelf.remove('one', 'maya').then(() => {
      isGone = true;
    });
    await device.until(() => isGone, 60_000);
    expect(device.see('one')).toBeUndefined();
  });
});
