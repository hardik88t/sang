import { describe, expect, it } from 'vitest';
import { SPEEDS, YOUTUBE } from '../src';
import { apart, Device, FakePlayer, FAR, NEAR, TestRoom, World } from './world';

/** Says its place only now and then, takes a while to jump and to start, and knows few speeds. */
class FakeYouTube extends FakePlayer {
  private said = 0;
  private saidAt = -Infinity;
  constructor(private w: World, jumpMs: number, startMs: number) { super(w, jumpMs, startMs, 900); this.limits = YOUTUBE; }
  read() {
    const s = super.read();
    if (this.w.now - this.saidAt > 180 || s.paused) { this.said = s.time; this.saidAt = this.w.now; }
    return { ...s, time: this.said };
  }
  setRate(rate: number) {
    if (!(SPEEDS as readonly number[]).includes(rate)) throw new Error(`YouTube has no speed ${rate}`);
    super.setRate(rate);
  }
}

function setup() {
  const world = new World();
  const room = new TestRoom(world);
  const a = new Device(room, 'Asha', NEAR, 70);
  const b = new Device(room, 'Ravi', FAR, -4_000);
  a.makePlayer = () => new FakeYouTube(world, 500, 350);
  b.makePlayer = () => new FakeYouTube(world, 1_400, 700);
  a.come();
  b.come();
  world.run(1_500);
  a.put('yt:x');
  return { world, room, a, b };
}

describe('YouTube in a room', () => {
  it('comes together without a jump after a slow start, and stays', () => {
    const { world, a, b } = setup();
    world.run(12_000);
    expect(apart(a, b)).toBeLessThan(0.2);
    expect(b.player!.jumps).toBeLessThanOrEqual(1);
    let worst = 0;
    for (let i = 0; i < 300; i++) { world.run(1_000); worst = Math.max(worst, apart(a, b)); }
    expect(worst).toBeLessThan(0.3);
  });

  it('makes the room wait while it loads', () => {
    const { world, room, b } = setup();
    world.run(12_000);
    b.player!.stall(6_000);
    world.run(2_500);
    expect(room.view()).toMatchObject({ running: false, waiting: [{ name: 'Ravi', why: 'load' }] });
    world.run(9_000);
    expect(room.view()).toMatchObject({ running: true, waiting: [] });
  });
});

describe('the end of a film', () => {
  it('waits a moment for whoever is a little behind, never longer', () => {
    const world = new World();
    const room = new TestRoom(world);
    const a = new Device(room, 'Asha', NEAR).come();
    const b = new Device(room, 'Ravi', NEAR).come();
    world.run(500);
    a.put('one');
    world.run(2_000);
    a.client.ask({ do: 'add', items: [{ key: 'two', title: 'Two' }, { key: 'three', title: 'Three' }] });
    a.client.press({ do: 'seek', to: 3_595 });
    world.run(3_000);
    b.player!.stall(500, true);
    let ended = 0;
    const last = b.player!;
    while (room.playback.film()?.key === 'one' && ended < 200) { world.run(50); ended += 1; }
    expect(room.playback.film()?.key).toBe('two');
    expect(last.time).toBeGreaterThan(3_599.4);

    world.run(500);
    a.client.press({ do: 'seek', to: 3_595 });
    world.run(3_500);
    b.engine.use(null);                                    // it never says it's done
    const from = world.now;
    while (room.playback.film()?.key === 'two' && world.now - from < 10_000) world.run(50);
    expect(room.playback.film()?.key).toBe('three');
    expect(world.now - from).toBeLessThan(3_500);
  });
});
