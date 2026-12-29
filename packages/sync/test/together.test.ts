import { describe, expect, it } from 'vitest';
import { apart, Device, FAR, FakePlayer, House, must, NEAR, type Net, World, worst } from '../src/testing/index.ts';

describe.each([
  ['a room that stays awake', false],
  ['a room that sleeps after every step', true],
])('%s', (_, sleepy) => {
  function setup(...nets: Array<[Net, number]>) {
    const world = new World();
    const room = new House(world, sleepy);
    const people = nets.map(([net, skew], i) => new Device(room, ['Asha', 'Ravi'][i] ?? 'Meera', net, skew).come());
    world.run(2_000);
    return { world, room, a: must(people[0]), b: people[1] ?? must(people[0]) };
  }
  const two = () => setup([NEAR, 3_000], [FAR, -45_000]);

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
      expect(a.film.time).toBe(0);
      expect(a.film.paused).toBe(true);
      world.run(2_500);
      expect(room.view().running).toBe(true);
      expect(worst(world, 20_000, a, b)).toBeLessThan(0.1);
      expect(apart(a, b)).toBeLessThan(0.08);
      expect([a.film.jumps, b.film.jumps]).toEqual([0, 0]);
    });

    it('stays together through a jump, and through a change of speed [Q-519]', () => {
      const { world, a, b } = two();
      a.put();
      world.run(5_000);
      b.client.press({ do: 'seek', to: 1_200 });
      world.run(1_500);
      expect(a.film.time).toBeGreaterThan(1_199);
      expect(worst(world, 5_000, a, b)).toBeLessThan(0.1);
      a.client.press({ do: 'rate', rate: 1.5 });
      world.run(6_000);
      expect(worst(world, 3_000, a, b)).toBeLessThan(0.1);
    });

    /** How far off the room `who` gets in the next four seconds, and the fastest it plays meanwhile. */
    function follow({ world, room }: ReturnType<typeof setup>, who: Device) {
      let [off, speed] = [0, 0];
      for (let t = 0; t < 4_000; t += 50) {
        world.run(50);
        off = Math.max(off, Math.abs(who.film.time - room.position()));
        speed = Math.max(speed, who.film.read().rate);
      }
      return { off, speed };
    }
    it.each([
      ['with someone', [NEAR, FAR]],
      ['alone', [FAR]],
    ])('a device that takes long to start does so in time once it has seen how long, %s', (_, nets) => {
      const all = setup(...nets.map((net): [Net, number] => [net, 9_000]));
      const { world, a, b } = all;
      b.makePlayer = () => new FakePlayer(world, 120, 280);
      a.put();
      world.run(10_000);
      for (const cmd of [{ do: 'pause' }, { do: 'play' }, { do: 'pause' }] as const) {
        a.client.press(cmd);
        world.run(3_000);
      }
      a.client.press({ do: 'play' });
      expect(follow(all, b).off).toBeLessThan(0.08);
      a.client.press({ do: 'seek', to: 900 });
      world.run(500);
      expect(follow(all, b).speed).toBeLessThan(1.04); // not told to hurry by more than anyone can hear
    });

    it('starts in time when the film’s own bytes hold up what the room says', () => {
      const all = two();
      const { world, room, a, b } = all;
      a.put();
      world.run(10_000);
      b.net = { up: 100, down: 500, jitter: 30 };
      b.makePlayer = () => new FakePlayer(world, 200, 60, 3_000);
      a.put('yt:next');
      while (room.on()?.key !== 'yt:next' || !room.view().running) world.run(50);
      expect(follow(all, b).speed).toBeLessThan(1.04);
    });

    it('pauses on the picture the person saw when they pressed', () => {
      const { world, a, b } = two();
      a.put();
      world.run(8_000);
      const saw = b.film.time;
      b.client.press({ do: 'pause' });
      expect(b.client.view()?.playing).toBe(false);
      world.run(0);
      expect(b.film.paused).toBe(true);
      world.run(1_500);
      expect(Math.abs(b.film.time - saw)).toBeLessThan(0.08);
      expect(apart(a, b)).toBeLessThan(0.07);
      b.client.press({ do: 'play' });
      world.run(1_000);
      expect(worst(world, 4_000, a, b)).toBeLessThan(0.1);
    });

    it('holds for 2×, and goes back when the holder’s connection breaks [Q-505]', () => {
      const { world, room, a, b } = two();
      a.put();
      world.run(4_000);
      b.client.press({ do: 'boost', on: true });
      world.run(500);
      expect(room.view()).toMatchObject({ rate: 2, boost: { name: 'Ravi' } });
      b.cut();
      expect(room.view()).toMatchObject({ rate: 1, boost: null });
      expect(a.film.paused).toBe(false);
    });
  });

  describe('waiting', () => {
    it('a hiccup stops nobody [Q-345]', () => {
      const { world, room, a, b } = two();
      a.put();
      world.run(5_000);
      for (let i = 0; i < 6; i++) {
        b.film.stall(500, true);
        world.run(1_500);
        expect(room.view().running).toBe(true);
      }
      expect(a.film.stops).toBe(0);
      world.run(10_000);
      expect(apart(a, b)).toBeLessThan(0.1);
    });

    it('a real stall stops everyone until it’s over, and they go on together [Q-346]', () => {
      const { world, room, a, b } = two();
      a.put();
      world.run(5_000);
      b.film.stall(4_000);
      world.run(1_000);
      expect(room.view()).toMatchObject({ running: false, waiting: [{ name: 'Ravi', why: 'load' }] });
      expect(a.film.paused).toBe(true);
      world.run(4_000);
      expect(room.view().running).toBe(true);
      world.run(12_000);
      expect(apart(a, b)).toBeLessThan(0.1);
    });

    it('“play anyway” goes on without them until they’re ready [Q-108]', () => {
      const { world, room, a, b } = two();
      a.put();
      world.run(5_000);
      b.film.stall(20_000);
      world.run(1_000);
      a.client.press({ do: 'force' });
      world.run(10_000);
      expect(room.view().running).toBe(true);
      expect(a.film.time).toBeGreaterThan(13);
      world.run(25_000);
      expect(apart(a, b)).toBeLessThan(0.1);
    });

    it('says who has to tap, and goes on once they do', () => {
      const { world, room, a, b } = two();
      b.makePlayer = () => {
        const p = new FakePlayer(world);
        p.why = 'tap';
        return p;
      };
      a.put();
      world.run(30_000);
      expect(room.view().waiting).toMatchObject([{ name: 'Ravi', why: 'tap' }]);
      delete b.film.why;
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

    it('never waits for a companion [Q-105]', () => {
      const { world, room, a } = two();
      new Device(room, 'Asha', NEAR, 0, true).come();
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
      const stops = a.film.stops;
      world.run(18_000);
      expect(a.film.stops).toBe(stops);
      expect(apart(a, b, c)).toBeLessThan(0.1);
    });

    it.each([0, 300])('a page loaded again, far away, is in step soon after its first picture (%i ms)', (restMs) => {
      const { world, room, a, b } = two();
      a.put();
      world.run(60_000);
      const c = new Device(room, 'Meera', FAR, 700_000);
      // Its film takes a while to come, from the place it was told to start at.
      c.makePlayer = () => {
        const p = new FakePlayer(world, 100, 40, 1_300, restMs);
        p.seek(c.client.position());
        return p;
      };
      c.come();
      world.run(3_600 + restMs);
      expect(worst(world, 3_000, a, b, c)).toBeLessThan(0.2);
      expect(c.film.jumps).toBeLessThan(4);
    });

    it('a short break in the connection stops nobody: the film plays on there by itself', () => {
      const { world, room, a, b } = two();
      a.put();
      world.run(10_000);
      b.cut();
      world.run(15_000);
      expect(b.film.paused).toBe(false);
      expect(apart(a, b)).toBeLessThan(0.15);
      b.back();
      world.run(6_000);
      expect(room.view().running).toBe(true);
      expect([a.film.stops, b.film.stops]).toEqual([0, 0]);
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
      b.back();
      world.run(12_000);
      expect(apart(a, b)).toBeLessThan(0.1);
    });

    it('away for so long that the room paused, a device stands still too, and nobody is thrown back', () => {
      const { world, room, a, b } = two();
      a.put();
      world.run(10_000);
      b.cut();
      world.run(41_000);
      expect(b.film.paused).toBe(false);
      world.run(2_000);
      expect(b.film.paused).toBe(true);
      expect(b.client.view()).toMatchObject({ playing: false, pausedFor: 'Ravi' });
      const stood = b.film.time;
      world.run(60_000);
      expect(b.film.time).toBe(stood);
      b.back();
      world.run(2_000);
      // The room heard of it at once here, so it paused 12 s before the page could be sure.
      expect(stood - room.position()).toBeGreaterThan(0);
      expect(stood - room.position()).toBeLessThan(13);
      expect(apart(a, b)).toBeLessThan(0.1);
      a.client.press({ do: 'play' });
      world.run(3_000);
      expect([a.film.paused, b.film.paused]).toEqual([false, false]);
      expect(apart(a, b)).toBeLessThan(0.1);
    });

    it('someone who wants to go on without the others while they’re away can', () => {
      const { world, a, b } = two();
      a.put();
      world.run(10_000);
      b.cut();
      world.run(50_000);
      const stood = b.film.time;
      b.client.press({ do: 'play' });
      world.run(120_000);
      expect(b.film.time - stood).toBeGreaterThan(118);
    });

    it('a computer that slept meanwhile stands where the room paused', () => {
      const { world, a, b } = two();
      a.put();
      world.run(10_000);
      b.cut();
      world.run(5_000);
      world.sleep(600_000, b.film);
      world.run(2_000);
      expect(b.film.paused).toBe(true);
      expect(b.client.position()).toBeLessThan(55);
    });

    it('nobody is missed who has another device in the room', () => {
      const { world, room, a, b } = two();
      new Device(room, 'Ravi').come();
      a.put();
      world.run(10_000);
      b.cut();
      world.run(60_000);
      expect([a.film.paused, b.film.paused]).toEqual([false, false]);
    });

    it('alone, the room carries on from where the device got to', () => {
      const { world, room, a } = setup([NEAR, 0]);
      a.put();
      world.run(10_000);
      a.cut();
      world.run(600_000);
      const got = a.film.time;
      expect(got).toBeGreaterThan(600);
      a.back();
      world.run(2_000);
      expect(room.view().playing).toBe(true);
      expect(Math.abs(a.film.time - got - 2)).toBeLessThan(0.6);
    });

    it('what’s pressed without a connection works on that device, and the room’s word counts after', () => {
      const { world, a, b } = two();
      a.put();
      world.run(10_000);
      b.cut();
      b.client.press({ do: 'pause' });
      world.run(5_000);
      expect(b.film.paused).toBe(true);
      expect(a.film.paused).toBe(false);
      b.client.press({ do: 'play' });
      world.run(1_000);
      expect(b.film.paused).toBe(false);
      b.back();
      world.run(10_000);
      expect(apart(a, b)).toBeLessThan(0.1);
    });

    it('a stall without a connection doesn’t skip film', () => {
      const { world, a, b } = two();
      a.put();
      world.run(10_000);
      b.cut();
      world.run(500);
      const at = b.film.time;
      b.film.stall(8_000);
      world.run(9_000);
      expect(b.film.jumps).toBe(0);
      expect(b.film.time - at).toBeLessThan(2);
      expect(b.film.paused).toBe(false);
    });

    it('a button that never reached the room is said, not lost', () => {
      const { world, a } = two();
      a.put();
      world.run(5_000);
      a.net = { up: 60_000, down: 60_000, jitter: 0 }; // the connection is dead, and nobody has noticed
      a.client.press({ do: 'pause' });
      expect(a.client.view()?.playing).toBe(false);
      world.run(7_000);
      expect(a.refused).toEqual(['']);
      expect(a.client.view()?.playing).toBe(true);
    });

    it('a room put away while the film runs goes on as if nothing happened', () => {
      const { world, room, a, b } = two();
      a.put();
      world.run(10_000);
      room.sleep();
      expect(room.view().running).toBe(true);
      world.run(5_000);
      expect([a.film.stops, b.film.stops, a.film.jumps, b.film.jumps]).toEqual([0, 0, 0, 0]);
      expect(apart(a, b)).toBeLessThan(0.1);
    });
  });
});
