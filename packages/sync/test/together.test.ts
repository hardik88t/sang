import { describe, expect, it } from 'vitest';
import { Device, FAR, FakePlayer, NEAR, TestRoom, World, apart, type Net } from './world';

function setup(...nets: Array<[Net, number]>) {
  const world = new World();
  const room = new TestRoom(world);
  const people = nets.map(([net, skew], i) => new Device(room, ['Asha', 'Ravi', 'Meera', 'Dev'][i]!, net, skew).come());
  world.run(2_000);
  return { world, room, people };
}
const two = () => {
  const { world, room, people } = setup([NEAR, 3_000], [FAR, -45_000]);
  return { world, room, a: people[0]!, b: people[1]! };
};
/** The furthest apart they get over a while. */
const worst = (world: World, ms: number, ...ds: Device[]) => {
  let most = 0;
  for (let t = 0; t < ms; t += 50) { world.run(50); most = Math.max(most, apart(...ds)); }
  return most;
};

describe('in time', () => {
  it('knows the room’s clock on a slow network with a wrong clock of its own', () => {
    const { world, a, b } = two();
    expect(Math.abs(a.client.clock.now() - world.now)).toBeLessThan(10);
    // Its network is slower one way than the other: half that difference can’t be seen.
    expect(Math.abs(b.client.clock.now() - world.now)).toBeLessThan(50);
  });

  it('starts a film once everyone has it, together', () => {
    const { world, room, a, b } = two();
    b.makePlayer = () => new FakePlayer(world, 200, 60, 2_500);
    a.put();
    world.run(1_500);
    expect(room.view().waiting.map((w) => w.name)).toEqual(['Ravi']);
    expect(a.player!.time).toBe(0);
    expect(a.player!.paused).toBe(true);
    world.run(2_500);
    expect(room.view().running).toBe(true);
    expect(worst(world, 20_000, a, b)).toBeLessThan(0.1);
    expect(apart(a, b)).toBeLessThan(0.08);
    expect([a.player!.jumps, b.player!.jumps]).toEqual([0, 0]);
  });

  it('stays together through a jump, and through a change of speed', () => {
    const { world, a, b } = two();
    a.put();
    world.run(5_000);
    b.client.press({ do: 'seek', to: 1_200 });
    world.run(1_500);
    expect(a.player!.time).toBeGreaterThan(1_199);
    expect(worst(world, 5_000, a, b)).toBeLessThan(0.1);
    a.client.press({ do: 'rate', rate: 1.5 });
    world.run(6_000);
    expect(worst(world, 3_000, a, b)).toBeLessThan(0.1);
  });

  it('pauses on the picture the person saw when they pressed', () => {
    const { world, a, b } = two();
    a.put();
    world.run(8_000);
    const saw = b.player!.time;
    b.client.press({ do: 'pause' });
    expect(b.client.view()!.playing).toBe(false);
    world.run(0);
    expect(b.player!.paused).toBe(true);
    world.run(1_500);
    expect(Math.abs(b.player!.time - saw)).toBeLessThan(0.08);
    expect(apart(a, b)).toBeLessThan(0.07);
    b.client.press({ do: 'play' });
    world.run(1_000);
    expect(worst(world, 4_000, a, b)).toBeLessThan(0.1);
  });

  it('holds for 2×, and goes back when the holder’s connection breaks', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(4_000);
    b.client.press({ do: 'boost', on: true });
    world.run(500);
    expect(room.view()).toMatchObject({ rate: 2, boost: { name: 'Ravi' } });
    b.cut();
    expect(room.view()).toMatchObject({ rate: 1, boost: null });
    expect(a.player!.paused).toBe(false);
  });
});

describe('waiting', () => {
  it('a hiccup stops nobody', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(5_000);
    for (let i = 0; i < 6; i++) { b.player!.stall(500, true); world.run(1_500); expect(room.view().running).toBe(true); }
    expect(a.player!.stops).toBe(0);
    world.run(10_000);
    expect(apart(a, b)).toBeLessThan(0.1);
  });

  it('a real stall stops everyone until it’s over, and they go on together', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(5_000);
    b.player!.stall(4_000);
    world.run(1_000);
    expect(room.view()).toMatchObject({ running: false, waiting: [{ name: 'Ravi', why: 'load' }] });
    expect(a.player!.paused).toBe(true);
    world.run(4_000);
    expect(room.view().running).toBe(true);
    world.run(12_000);
    expect(apart(a, b)).toBeLessThan(0.1);
  });

  it('“play anyway” goes on without them until they’re ready', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(5_000);
    b.player!.stall(20_000);
    world.run(1_000);
    a.client.press({ do: 'force' });
    world.run(10_000);
    expect(room.view().running).toBe(true);
    expect(a.player!.time).toBeGreaterThan(13);
    world.run(25_000);
    expect(apart(a, b)).toBeLessThan(0.1);
  });

  it('says who has to tap, and goes on once they do', () => {
    const { world, room, a, b } = two();
    b.makePlayer = () => { const p = new FakePlayer(world); p.why = 'tap'; return p; };
    a.put();
    world.run(30_000);
    expect(room.view().waiting).toEqual([{ id: 'Ravi', name: 'Ravi', why: 'tap' }]);
    delete b.player!.why;
    world.run(1_500);
    expect(room.view().running).toBe(true);
  });

  it('doesn’t wait for a page that never answers', () => {
    const { world, room, a, b } = two();
    b.engine.use = () => {};
    a.put();
    world.run(5_000);
    expect(room.view().running).toBe(false);
    world.run(6_000);
    expect(room.view().running).toBe(true);
  });

  it('never waits for a companion', () => {
    const { world, room, a } = two();
    new Device(room, 'phone', NEAR, 0, false, 'Asha').come();
    a.put();
    world.run(3_000);
    expect(room.view().running).toBe(true);
  });
});

describe('coming and going', () => {
  it('someone who comes in late stops nobody, and is soon in step', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(60_000);
    const c = new Device(room, 'Meera', FAR, 700_000);
    c.makePlayer = () => new FakePlayer(world, 400, 80, 5_000);
    c.come();
    const stops = a.player!.stops;
    world.run(18_000);
    expect(a.player!.stops).toBe(stops);
    expect(apart(a, b, c)).toBeLessThan(0.1);
  });

  it('a short break in the connection stops nobody: the film plays on there by itself', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(10_000);
    b.cut();
    world.run(15_000);
    expect(b.player!.paused).toBe(false);
    expect(apart(a, b)).toBeLessThan(0.15);
    b.come();
    world.run(6_000);
    expect(room.view().running).toBe(true);
    expect([a.player!.stops, b.player!.stops]).toEqual([0, 0]);
    expect(apart(a, b)).toBeLessThan(0.1);
  });

  it('a long one pauses the room, and says for whom', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(10_000);
    b.cut();
    world.run(29_000);
    expect(room.view().playing).toBe(true);
    world.run(2_500);
    expect(room.view()).toMatchObject({ playing: false, pausedFor: 'Ravi' });
    expect(room.said.at(-1)).toMatch(/^Paused: Ravi lost their connection/);
    a.client.press({ do: 'play' });
    world.run(1_000);
    expect(room.view()).toMatchObject({ running: true, pausedFor: null });
    b.come();
    world.run(12_000);
    expect(apart(a, b)).toBeLessThan(0.1);
  });

  it('alone, the room carries on from where the device got to', () => {
    const { world, room, people: [a] } = setup([NEAR, 0]);
    a!.put();
    world.run(10_000);
    a!.cut();
    world.run(600_000);
    const got = a!.player!.time;
    expect(got).toBeGreaterThan(600);
    a!.come();
    world.run(2_000);
    expect(room.view().playing).toBe(true);
    expect(Math.abs(a!.player!.time - got - 2)).toBeLessThan(0.6);
  });

  it('what’s pressed without a connection works on that device, and the room’s word counts after', () => {
    const { world, a, b } = two();
    a.put();
    world.run(10_000);
    b.cut();
    b.client.press({ do: 'pause' });
    world.run(5_000);
    expect(b.player!.paused).toBe(true);
    expect(a.player!.paused).toBe(false);
    b.client.press({ do: 'play' });
    world.run(1_000);
    expect(b.player!.paused).toBe(false);
    b.come();
    world.run(10_000);
    expect(apart(a, b)).toBeLessThan(0.1);
  });

  it('a stall without a connection doesn’t skip film', () => {
    const { world, a, b } = two();
    a.put();
    world.run(10_000);
    b.cut();
    world.run(500);
    const at = b.player!.time;
    b.player!.stall(8_000);
    world.run(9_000);
    expect(b.player!.jumps).toBe(0);
    expect(b.player!.time - at).toBeLessThan(2);
    expect(b.player!.paused).toBe(false);
  });

  it('a button that never reached the room is said, not lost', () => {
    const { world, a } = two();
    a.put();
    world.run(5_000);
    a.up = false;                 // the connection is dead, and nobody has noticed
    const send = a.client;
    a.net = { up: 60_000, down: 60_000, jitter: 0 };
    a.up = true;
    send.press({ do: 'pause' });
    expect(a.client.view()!.playing).toBe(false);
    world.run(7_000);
    expect(a.refused).toEqual(['']);
    expect(a.client.view()!.playing).toBe(true);
  });

  it('a room put away while the film runs goes on as if nothing happened', () => {
    const { world, room, a, b } = two();
    a.put();
    world.run(10_000);
    room.sleepAndWake();
    expect(room.view().running).toBe(true);
    world.run(5_000);
    expect([a.player!.stops, b.player!.stops, a.player!.jumps, b.player!.jumps]).toEqual([0, 0, 0, 0]);
    expect(apart(a, b)).toBeLessThan(0.1);
  });
});
