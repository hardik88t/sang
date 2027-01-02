import { describe, expect, it } from 'vitest';
import { Device, FAR, House, must, NEAR, World } from '../src/testing/index.ts';

describe.each([
  ['awake', false],
  ['asleep after every step', true],
])('films in a room, %s', (_, sleepy) => {
  function setup() {
    const world = new World();
    const room = new House(world, sleepy);
    const a = new Device(room, 'Asha', NEAR, 5).come();
    const b = new Device(room, 'Ravi', FAR, -9).come();
    world.run(2_000);
    return { world, room, a, b };
  }
  const items = (...keys: string[]) => keys.map((key) => ({ key, title: key.toUpperCase() }));
  const keys = (list: Array<{ key: string }>) => list.map((x) => x.key).join(' ');

  describe('putting a film on', () => {
    it('the last one asked for plays, however long each takes to open [Q-391]', () => {
      const { world, room, a, b } = setup();
      room.openMs = (key) => (key === 'slow' ? 4_000 : 300);
      a.put('slow');
      world.run(500);
      expect(room.view().opening).toEqual({ title: 'slow', by: 'Asha' });
      b.put('quick');
      world.run(6_000);
      expect(room.on()?.key).toBe('quick');
      expect(room.said).toEqual(['Ravi put on quick']);
    });

    it('the film on now plays on while the next one opens, and stays if that fails', () => {
      const { world, room, a, b } = setup();
      a.put('one');
      world.run(4_000);
      room.openMs = () => 3_000;
      room.film = () => 'Couldn’t reach that link.';
      b.put('two');
      world.run(2_000);
      expect(room.view()).toMatchObject({ running: true, opening: { title: 'two' } });
      world.run(2_000);
      expect(room.view()).toMatchObject({ running: true, opening: null });
      expect(room.on()?.key).toBe('one');
    });

    it('a button pressed for the film before doesn’t touch the new one', () => {
      const { world, room, a, b } = setup();
      a.put('one');
      world.run(4_000);
      a.put('two');
      world.run(60 + 15);
      b.client.press({ do: 'seek', to: 900 }); // it hasn't heard yet
      world.run(3_000);
      expect(room.on()?.key).toBe('two');
      expect(room.position()).toBeLessThan(10);
      expect(b.refused).toEqual(['The room moved on to another film.']);
    });

    it('starts paused, and at a place, when asked to', () => {
      const { world, room, a } = setup();
      a.put('one', { play: false, pos: 77 });
      world.run(3_000);
      expect(room.view()).toMatchObject({ playing: false, running: false, pos: 77, waiting: [] });
      expect(a.film.time).toBeCloseTo(77);
    });
  });

  describe('the queue', () => {
    const near = (d: Device) => {
      d.client.press({ do: 'seek', to: 3_594 });
    };

    it('moves on once when everyone’s film ends [Q-113]', () => {
      const { world, room, a, b } = setup();
      a.put('one');
      world.run(2_000);
      a.client.ask({ do: 'add', items: items('two', 'three') });
      near(b);
      world.run(12_000);
      expect(room.on()?.key).toBe('two');
      expect(keys(room.queue().items)).toBe('three');
      expect(keys(room.queue().earlier)).toBe('one');
      expect(room.opens).toEqual(['one', 'two']);
      expect(room.view().running).toBe(true);
    });

    it('leaves out one that doesn’t open, and says so', () => {
      const { world, room, a } = setup();
      a.put('one');
      a.client.ask({ do: 'add', items: items('gone', 'three') });
      world.run(2_000);
      room.film = (item) =>
        item.key === 'gone'
          ? 'That YouTube video isn’t available: it may be private or removed.'
          : { ...item, kind: 'film', length: 100 };
      near(a);
      world.run(12_000);
      expect(room.on()?.key).toBe('three');
      expect(room.said).toContain(
        'GONE didn’t open, so it was left out. That YouTube video isn’t available: it may be private or removed.',
      );
    });

    it('stops at the end with nothing queued; play starts it over, and going back plays on', () => {
      const { world, room, a } = setup();
      a.put('one');
      world.run(2_000);
      near(a);
      world.run(10_000);
      expect(room.view()).toMatchObject({ playing: false, over: true, pos: 3_600 });
      a.client.press({ do: 'play' });
      world.run(2_000);
      expect(room.view()).toMatchObject({ playing: true, over: false });
      expect(room.position()).toBeLessThan(3);
      near(a);
      world.run(10_000);
      a.client.press({ do: 'seek', to: 60 });
      world.run(3_000);
      expect(room.view()).toMatchObject({ playing: true, running: true });
    });

    it('ends by the room’s clock when no device says so', () => {
      const { world, room, a, b } = setup();
      a.put('one');
      a.client.ask({ do: 'add', items: items('two') });
      world.run(2_000);
      for (const d of [a, b]) d.engine.use(null);
      a.client.press({ do: 'seek', to: 3_595 });
      world.run(25_000);
      expect(room.on()?.key).toBe('two');
    });

    it('two people changing it at once each change what they meant to [Q-376]', () => {
      const { world, room, a, b } = setup();
      a.client.ask({ do: 'add', items: items('one', 'two', 'three', 'four') });
      world.run(500);
      const id = (key: string) => room.queue().items.find((x) => x.key === key)?.id ?? '';
      a.client.ask({ do: 'remove', item: id('one') });
      b.client.ask({ do: 'move', item: id('four'), before: id('two') });
      world.run(500);
      expect(keys(room.queue().items)).toBe('four two three');
    });

    it('whichever one is picked, the order stays: what lies before it is earlier, what lies after it waits [Q-111, Q-112]', () => {
      const { world, room, a } = setup();
      a.client.ask({
        do: 'put',
        item: { key: 'three', title: 'THREE' },
        queue: { items: items('four', 'five'), earlier: items('one', 'two'), name: 'Series' },
      });
      world.run(1_000);
      expect(room.said).toContain('Asha queued 2 videos from Series');
      a.client.ask({ do: 'jump', item: must(room.queue().earlier[0]).id });
      world.run(1_000);
      const q = room.queue();
      expect([keys(q.earlier), q.now?.key, keys(q.items)]).toEqual(['', 'one', 'two three four five']);
      a.client.ask({ do: 'jump', item: must(q.items[1]).id });
      world.run(1_000);
      const r = room.queue();
      expect([keys(r.earlier), r.now?.key, keys(r.items)]).toEqual(['one two', 'three', 'four five']);
      a.client.ask({ do: 'remove', item: must(r.earlier[0]).id });
      world.run(500);
      expect(keys(room.queue().earlier)).toBe('two');
    });

    const list = (room: House) => {
      const q = room.queue();
      return [keys(q.earlier), q.now?.key, keys(q.items)];
    };
    const series = (a: Device, on: string, earlier: string[], after: string[]) =>
      a.client.ask({
        do: 'put',
        item: { key: on, title: on.toUpperCase() },
        queue: { items: items(...after), earlier: items(...earlier), name: 'Series' },
      });

    it('something new takes the place of the whole queue, and what was added while it opened stays', () => {
      const { world, room, a, b } = setup();
      series(a, 'three', ['one', 'two'], ['four']);
      world.run(1_000);
      b.client.ask({ do: 'add', items: items('hers') });
      world.run(500);
      expect(list(room)).toEqual(['one two', 'three', 'four hers']);
      expect(room.queue().name).toBe('Series');

      room.openMs = () => 2_000;
      a.put('new');
      world.run(500);
      expect(list(room)).toEqual(['one two', 'three', 'four hers']); // until it's open
      b.client.ask({ do: 'add', items: items('late') });
      world.run(3_000);
      expect(list(room)).toEqual(['', 'new', 'late']);
      expect(room.queue().name).toBeUndefined();
    });

    it('a film that doesn’t open leaves the queue as it was', () => {
      const { world, room, a } = setup();
      series(a, 'two', ['one'], ['three']);
      world.run(1_000);
      room.film = () => 'Couldn’t reach that link.';
      series(a, 'x', [], ['y']);
      world.run(1_000);
      expect(list(room)).toEqual(['one', 'two', 'three']);
    });

    it('the rest of a playlist may come after its film was put on, also while that still opens', () => {
      const { world, room, a } = setup();
      a.put('before');
      a.client.ask({ do: 'add', items: items('old') });
      world.run(1_000);
      for (const openMs of [2_000, 10]) {
        room.openMs = () => openMs;
        a.put('two');
        world.run(200);
        a.client.ask({ do: 'around', items: items('three'), earlier: items('one'), name: 'Series' });
        world.run(3_000);
        expect(list(room)).toEqual(['one', 'two', 'three']);
        expect(room.queue().name).toBe('Series');
      }
    });

    it('any of them can be moved, past the one that’s on too, which plays on', () => {
      const { world, room, a } = setup();
      series(a, 'three', ['one', 'two'], ['four', 'five']);
      world.run(1_000);
      const move = (key: string, before: string | null) => {
        const { earlier, now, items } = room.queue();
        const id = (k: string) => must([...earlier, now, ...items].find((x) => x?.key === k)).id;
        a.client.ask({ do: 'move', item: id(key), before: before && id(before) });
        world.run(500);
        return list(room);
      };
      expect(move('one', 'four')).toEqual(['two', 'three', 'one four five']);
      expect(move('five', 'two')).toEqual(['five two', 'three', 'one four']);
      expect(move('three', null)).toEqual(['five two one four', 'three', '']);
      expect(move('three', 'five')).toEqual(['', 'three', 'five two one four']);
      expect(room.opens).toEqual(['three']);
    });

    it('once the last one is over, what is added starts', () => {
      const { world, room, a } = setup();
      a.put('one');
      world.run(2_000);
      near(a);
      world.run(10_000);
      expect(room.view().over).toBe(true);
      a.client.ask({ do: 'add', items: items('two', 'three') });
      world.run(2_000);
      expect(list(room)).toEqual(['one', 'two', 'three']);
      expect(room.view()).toMatchObject({ running: true, over: false });
    });

    it('goes on from a second in one that waits', () => {
      const { world, room, a } = setup();
      series(a, 'one', [], ['two', 'three']);
      world.run(1_000);
      a.client.ask({ do: 'jump', item: must(room.queue().items[1]).id, pos: 90 });
      world.run(2_000);
      expect(list(room)).toEqual(['one two', 'three', '']);
      expect(room.position()).toBeGreaterThan(90);
    });

    it('holds 200. What was on first makes room, and it says when no more fit', () => {
      const { world, room, a } = setup();
      const many = (n: number, name: string) => Array.from({ length: n }, (_, i) => `${name}${i}`);
      series(a, 'on', many(100, 'e'), many(97, 'v'));
      world.run(1_000);
      a.client.ask({ do: 'add', items: items('x', 'y', 'z', 'last'), name: 'Few' });
      world.run(500);
      const q = room.queue();
      expect([q.earlier.length, q.items.length]).toEqual([98, 101]);
      expect(q.earlier[0]?.key).toBe('e2');
      a.client.ask({ do: 'add', items: items(...many(150, 'w')), name: 'Long' });
      a.client.ask({ do: 'add', items: items('late') });
      world.run(500);
      expect([room.queue().earlier.length, room.queue().items.length]).toEqual([0, 199]);
      expect(a.refused).toEqual([
        'Only 98 videos fit in the queue (200 at most).',
        'The queue is full (200 videos at most).',
      ]);
    });
  });

  describe('a film shared from a device', () => {
    it('goes with that device, but not at a short break in its connection', () => {
      const { world, room, a, b } = setup();
      b.client.ask({ do: 'share', title: 'Holiday' });
      world.run(2_000);
      expect(room.on()).toMatchObject({ key: `shared:${b.id}`, host: b.id, title: 'Holiday' });
      b.cut();
      world.run(5_000);
      expect(room.on()?.host).toBe(b.id);
      b.back();
      world.run(1_000);
      b.leave();
      world.run(500);
      expect(room.on()).toBeNull();
      expect(room.view().playing).toBe(false);
      world.run(500);
      expect(a.client.film()).toBeNull();
    });
  });

  describe('a copy that stopped partway', () => {
    it('pauses where it ends, and the queue stays', () => {
      const { world, room, a } = setup();
      room.film = (item) => ({ ...item, kind: 'film', length: 100, until: 100 });
      a.put('half');
      a.client.ask({ do: 'add', items: items('two') });
      world.run(2_000);
      a.client.press({ do: 'seek', to: 96 });
      world.run(9_000);
      expect(room.on()?.key).toBe('half');
      expect(room.view().playing).toBe(false);
      expect(room.said.filter((x) => /as far as the copy goes/.test(x))).toHaveLength(1);
    });
  });
});
