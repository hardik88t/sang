import { createStore } from '@sang/kit';
import { Device, House, must, NEAR, World } from '@sang/sync/testing';
import { describe, expect, it } from 'vitest';
import { createTvEngine } from '../../src/features/cast/engine.ts';
import type { TvNow, TvOrder } from '../../src/features/cast/follow.ts';
import type { Tv, TvFilm, TvState } from '../../src/features/cast/tv.ts';

/** A TV that takes a while over everything it's told. */
function fakeTv(world: World, { loadMs = 3_000, slow = 1_500, cannot = false } = {}) {
  let film: TvFilm | null = null;
  let at = 0;
  let since = world.now;
  let playing = false;
  let busyTill = 0;
  let idle: string | null = null;
  const move = () => {
    const from = Math.max(since, busyTill);
    if (playing && world.now > from) at = Math.min(100, at + (world.now - from) / 1000);
    since = world.now;
    if (at >= 100 && film) {
      idle = 'FINISHED';
      playing = false;
    }
  };
  const tv = {
    left: 0,
    cleared: 0,
    loads: 0,
    state: createStore<TvState>({ ready: true, found: true, name: 'Living room' }),
    start() {},
    choose: async () => true,
    leave() {
      tv.left += 1;
    },
    load(f: TvFilm) {
      tv.loads += 1;
      return new Promise<void>((resolve, reject) => {
        world.in(400, () => {
          if (cannot) {
            reject(new Error('LOAD_FAILED'));
            return;
          }
          film = f;
          at = f.pos;
          since = world.now;
          busyTill = world.now + loadMs;
          playing = f.play;
          idle = null;
          resolve();
        });
      });
    },
    has: () => (film && !idle ? film.id : null),
    now(): TvNow | null {
      move();
      return (
        film && {
          state: idle ? 'IDLE' : world.now < busyTill ? 'BUFFERING' : playing ? 'PLAYING' : 'PAUSED',
          time: at,
          duration: 100,
          rate: 1,
          idleReason: idle,
        }
      );
    },
    tell(o: TvOrder) {
      move();
      if (o.do === 'seek') {
        at = o.to;
        since = world.now;
        busyTill = world.now + slow;
      } else if (o.do !== 'rate')
        world.in(300, () => {
          move();
          playing = o.do === 'play';
        });
    },
    clear() {
      tv.cleared += 1;
      film = null;
    },
    sound: () => ({ volume: 1, muted: false }),
    setSound() {},
    /** Someone uses the TV's own remote. */
    remote(on: boolean) {
      move();
      playing = on;
    },
    unplug(why: string) {
      move();
      idle = why;
    },
  };
  return tv satisfies Tv;
}

function setup(o?: Parameters<typeof fakeTv>[1]) {
  const world = new World();
  const room = new House(world);
  room.film = (item) => ({ ...item, kind: 'film', length: 100 });
  const a = new Device(room, 'Asha', NEAR, 12).come();
  const b = new Device(room, 'Ravi', NEAR, -8).come();
  const tv = fakeTv(world, o);
  const failed: string[] = [];
  const engine = createTvEngine({
    client: b.client,
    tv,
    timers: { now: () => world.now - 8, after: world.timers.after },
    failed: (w) => failed.push(w),
  });
  const run = async (ms: number) => {
    for (let i = 0; i < ms; i += 50) {
      await Promise.resolve();
      await Promise.resolve();
      world.run(50);
    }
  };
  const cast = async () => {
    await run(500); // both are in
    a.put('one');
    await run(400);
    b.engine.use(null);
    engine.use({ id: 'one', url: 'https://films.example/one.mp4', type: 'video/mp4', title: 'One' }, room.view().turn);
  };
  return { world, room, a, b, tv, engine, failed, run, cast };
}

describe('a room with one of its people on a TV', () => {
  it('waits for the TV, then both play together', async () => {
    const s = setup();
    await s.cast();
    await s.run(2_000);
    expect(s.room.view()).toMatchObject({ running: false, waiting: [{ name: 'Ravi' }] });
    await s.run(12_000);
    expect(s.room.view()).toMatchObject({ running: true, waiting: [] });
    expect(Math.abs(must(s.tv.now()).time - s.a.film.time)).toBeLessThan(1.5);
  });
  it('jumps with the room, and the room starts when the TV is there', async () => {
    const s = setup();
    await s.cast();
    await s.run(10_000);
    s.a.client.press({ do: 'seek', to: 60 });
    await s.run(1_000);
    expect(s.room.view().waiting).toMatchObject([{ name: 'Ravi' }]);
    await s.run(9_000);
    expect(s.room.view().running).toBe(true);
    expect(must(s.tv.now()).time).toBeGreaterThan(62);
    expect(Math.abs(must(s.tv.now()).time - s.a.film.time)).toBeLessThan(1.5);
  });
  it('listens to the TV’s own remote', async () => {
    const s = setup();
    await s.cast();
    await s.run(15_000);
    s.tv.remote(false);
    await s.run(3_000);
    expect(s.room.view().playing).toBe(false);
  });
  it('says so when the TV can’t play it, and stops there', async () => {
    const s = setup({ cannot: true });
    await s.cast();
    await s.run(2_000);
    expect(s.failed).toEqual(['cannot']);
    expect(s.engine.on()).toBe(false);
  });
  it('gives up on a TV that never starts', async () => {
    const s = setup({ loadMs: 1e9 });
    await s.cast();
    await s.run(47_000);
    expect(s.failed).toEqual(['late']);
  });
  it('lets go when the TV is stopped by hand', async () => {
    const s = setup();
    await s.cast();
    await s.run(12_000);
    s.tv.unplug('CANCELLED');
    await s.run(1_000);
    expect([s.tv.left, s.engine.on()]).toEqual([1, false]);
  });
  it('moves the room on at the end, and plays it again after a replay', async () => {
    const s = setup();
    await s.cast();
    await s.run(12_000);
    s.a.client.press({ do: 'seek', to: 94 });
    await s.run(15_000);
    expect(s.room.view()).toMatchObject({ playing: false, over: true });
    const loads = s.tv.loads;
    s.a.client.press({ do: 'play' });
    await s.run(12_000);
    expect(s.tv.loads).toBe(loads + 1);
    expect(s.room.view().running).toBe(true);
    expect(Math.abs(must(s.tv.now()).time - s.a.film.time)).toBeLessThan(1.5);
  });
});
