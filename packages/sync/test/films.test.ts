import { describe, expect, it } from 'vitest';
import { createPlayback, TIMES, type Effect, type SavedPlayback } from '../src';
import { Device, FAR, NEAR, TestRoom, World } from './world';

function setup() {
  const world = new World();
  const room = new TestRoom(world);
  const a = new Device(room, 'Asha', NEAR, 5).come();
  const b = new Device(room, 'Ravi', FAR, -9).come();
  world.run(2_000);
  return { world, room, a, b };
}
const items = (...keys: string[]) => keys.map((key) => ({ key, title: key.toUpperCase() }));
const keys = (list: Array<{ key: string }>) => list.map((x) => x.key).join(' ');

describe('putting a film on', () => {
  it('the last one asked for plays, however long each takes to open', () => {
    const { world, room, a, b } = setup();
    room.openMs = (key) => (key === 'slow' ? 4_000 : 300);
    a.put('slow');
    world.run(500);
    expect(room.view().opening).toEqual({ title: 'slow', by: 'Asha' });
    b.put('quick');
    world.run(6_000);
    expect(room.playback.film()?.key).toBe('quick');
    expect(room.said).toEqual(['Ravi put on quick']);
  });

  it('the film on now plays on while the next one opens, and stays if that fails', () => {
    const { world, room, a, b } = setup();
    a.put('one');
    world.run(4_000);
    room.openMs = () => 3_000;
    room.film = () => 'That link refused.';
    b.put('two');
    world.run(2_000);
    expect(room.view()).toMatchObject({ running: true, opening: { title: 'two' } });
    world.run(2_000);
    expect(room.view()).toMatchObject({ running: true, opening: null });
    expect(room.playback.film()?.key).toBe('one');
  });

  it('a button pressed for the film before doesn’t touch the new one', () => {
    const { world, room, a, b } = setup();
    a.put('one');
    world.run(4_000);
    a.put('two');
    world.run(60 + 15);
    b.client.press({ do: 'seek', to: 900 });          // it hasn't heard yet
    world.run(3_000);
    expect(room.playback.film()?.key).toBe('two');
    expect(room.playback.position(world.now)).toBeLessThan(10);
    expect(b.refused).toEqual(['The room moved on to another film.']);
  });

  it('starts paused, and at a place, when asked to', () => {
    const { world, room, a } = setup();
    a.put('one', { play: false, pos: 77 });
    world.run(3_000);
    expect(room.view()).toMatchObject({ playing: false, running: false, pos: 77, waiting: [] });
    expect(a.player!.time).toBeCloseTo(77);
  });
});

describe('the queue', () => {
  const near = (room: TestRoom, d: Device) => { d.client.press({ do: 'seek', to: 3_594 }); };

  it('moves on once when everyone’s film ends', () => {
    const { world, room, a, b } = setup();
    a.put('one');
    world.run(2_000);
    a.client.ask({ do: 'add', items: items('two', 'three') });
    near(room, b);
    world.run(12_000);
    expect(room.playback.film()?.key).toBe('two');
    expect(keys(room.playback.queue().items)).toBe('three');
    expect(keys(room.playback.queue().earlier)).toBe('one');
    expect(room.opens.map((o) => o.item.key)).toEqual(['one', 'two']);
    expect(room.view().running).toBe(true);
  });

  it('leaves out one that doesn’t open, and says so', () => {
    const { world, room, a } = setup();
    a.put('one');
    a.client.ask({ do: 'add', items: items('gone', 'three') });
    world.run(2_000);
    room.film = (item) => (item.key === 'gone' ? 'It was removed.' : { ...item, length: 100 });
    near(room, a);
    world.run(12_000);
    expect(room.playback.film()?.key).toBe('three');
    expect(room.said).toContain('GONE didn’t open, so it was left out. It was removed.');
  });

  it('stops at the end with nothing queued; play starts it over, and going back plays on', () => {
    const { world, room, a } = setup();
    a.put('one');
    world.run(2_000);
    near(room, a);
    world.run(10_000);
    expect(room.view()).toMatchObject({ playing: false, over: true, pos: 3_600 });
    a.client.press({ do: 'play' });
    world.run(2_000);
    expect(room.view()).toMatchObject({ playing: true, over: false });
    expect(room.playback.position(world.now)).toBeLessThan(3);
    near(room, a);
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
    expect(room.playback.film()?.key).toBe('two');
  });

  it('two people changing it at once each change what they meant to', () => {
    const { world, room, a, b } = setup();
    a.client.ask({ do: 'add', items: items('one', 'two', 'three', 'four') });
    world.run(500);
    const id = (key: string) => room.playback.queue().items.find((x) => x.key === key)!.id;
    a.client.ask({ do: 'remove', item: id('one') });
    b.client.ask({ do: 'move', item: id('four'), before: id('two') });
    world.run(500);
    expect(keys(room.playback.queue().items)).toBe('four two three');
  });

  it('going back to an earlier one puts the ones after it in the queue again', () => {
    const { world, room, a } = setup();
    a.client.ask({ do: 'put', item: items('three')[0]!, queue: { items: items('four', 'five'), earlier: items('one', 'two'), name: 'Series' } });
    world.run(1_000);
    expect(room.said).toContain('Asha queued 2 videos from Series');
    a.client.ask({ do: 'jump', item: room.playback.queue().earlier[0]!.id });
    world.run(1_000);
    const q = room.playback.queue();
    expect([keys(q.earlier), q.now?.key, keys(q.items)]).toEqual(['', 'one', 'two three four five']);
    a.client.ask({ do: 'jump', item: q.items[1]!.id });
    world.run(1_000);
    const r = room.playback.queue();
    expect([keys(r.earlier), r.now?.key, keys(r.items)]).toEqual(['one', 'three', 'two four five']);
  });

  it('holds 50, and says when no more fit', () => {
    const { world, room, a } = setup();
    a.client.ask({ do: 'add', items: items(...Array.from({ length: 48 }, (_, i) => `v${i}`)), name: 'Long' });
    a.client.ask({ do: 'add', items: items('x', 'y', 'z') });
    a.client.ask({ do: 'add', items: items('late') });
    world.run(500);
    expect(room.playback.queue().items).toHaveLength(50);
    expect(a.refused).toEqual(['Only 2 videos fit in the queue (50 at most).', 'The queue is full (50 videos at most).']);
  });
});

describe('a film shared from a device', () => {
  it('goes with that device, but not at a short break in its connection', () => {
    const { world, room, a, b } = setup();
    b.client.ask({ do: 'share', title: 'Holiday', length: 600 });
    world.run(2_000);
    expect(room.playback.film()).toMatchObject({ key: 'p2p:Ravi', host: 'Ravi', title: 'Holiday' });
    b.cut();
    world.run(5_000);
    expect(room.playback.film()?.host).toBe('Ravi');
    b.come();
    world.run(1_000);
    b.leave();
    expect(room.playback.film()).toBeNull();
    expect(room.view().playing).toBe(false);
    world.run(500);
    expect(a.client.film()).toBeNull();
  });
});

it('a film that plays on nobody’s device stands still', () => {
  const p = createPlayback();
  for (const id of ['a', 'b']) p.join({ id, name: id, person: id, plays: true }, 0);
  const open = p.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'url:x', title: 'X' } } }, 0).find((e) => e.do === 'open');
  p.opened((open as { id: number }).id, { key: 'url:x', title: 'X' }, 0);
  const no = (id: string) => p.message(id, { t: 'pb.ready', cue: p.view(100).cue, ready: false, why: 'no' }, 100);
  no('a');
  expect(p.view(100).running).toBe(false);
  no('b');
  expect(p.view(60_000)).toMatchObject({ running: false, pos: 0, waiting: [], unable: [{ id: 'a' }, { id: 'b' }] });
  p.message('b', { t: 'pb.ready', cue: p.view(0).cue, ready: true }, 60_000);
  expect(p.view(60_000).running).toBe(true);
});

describe('the direct way to a shared film', () => {
  it('is only between who shares it and who watches', () => {
    const p = createPlayback();
    for (const id of ['a', 'b', 'c']) p.join({ id, name: id, person: id, plays: true }, 1_000);
    const peer = (from: string, to: string) => p.message(from, { t: 'pb.peer', to, data: { want: true } }, 1_000);
    expect(peer('b', 'a')).toEqual([]);
    p.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'share', title: 'Holiday' } }, 1_000);
    expect(peer('b', 'a')).toEqual([{ do: 'send', to: 'a', msg: { t: 'pb.peer', from: 'b', data: { want: true } } }]);
    expect(peer('a', 'c')).toHaveLength(1);
    expect(peer('b', 'c')).toEqual([]);
    expect(peer('a', 'nobody')).toEqual([]);
  });
});

describe('a copy that stopped partway', () => {
  it('pauses where it ends, and the queue stays', () => {
    const { world, room, a } = setup();
    room.film = (item) => ({ ...item, length: 100, until: 100 });
    a.put('half');
    a.client.ask({ do: 'add', items: items('two') });
    world.run(2_000);
    a.client.press({ do: 'seek', to: 96 });
    world.run(9_000);
    expect(room.playback.film()?.key).toBe('half');
    expect(room.view().playing).toBe(false);
    expect(room.said.filter((x) => /as far as the copy goes/.test(x))).toHaveLength(1);
  });
});

describe('what the room keeps', () => {
  const sent = (effects: Effect[], t: string) => effects.filter((e) => e.do === 'send' && e.msg.t === t).length;

  it('sends the queue and the film only when they change', () => {
    const p = createPlayback();
    p.join({ id: 'a', name: 'Asha', person: 'a', plays: true }, 1_000);
    p.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'one', title: 'One' } } }, 1_000);
    const on = p.opened(1, { key: 'one', title: 'One', length: 100 }, 1_100);
    expect([sent(on, 'pb.film'), sent(on, 'pb'), sent(on, 'q')]).toEqual([1, 1, 1]);
    const ready = p.message('a', { t: 'pb.ready', cue: p.view(1_200).cue, ready: true }, 1_200);
    expect([sent(ready, 'pb.film'), sent(ready, 'pb'), sent(ready, 'q')]).toEqual([0, 1, 0]);
    expect(p.message('a', { t: 'pb.ready', cue: p.view(1_300).cue, ready: true }, 1_300)).toEqual([]);
  });

  it('comes back as it was, and treats who isn’t there any more as cut off', () => {
    const p = createPlayback();
    for (const id of ['a', 'b']) p.join({ id, name: id, person: id, plays: true }, 1_000);
    p.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'one', title: 'One' } } }, 1_000);
    p.opened(1, { key: 'one', title: 'One', length: 1_000 }, 1_000);
    for (const id of ['a', 'b']) p.message(id, { t: 'pb.ready', cue: 1, ready: true }, 1_000);
    const kept = JSON.parse(JSON.stringify(p.saved())) as SavedPlayback;
    const q = createPlayback(kept);
    q.returned(['a'], 61_000);
    expect(q.view(61_000)).toMatchObject({ running: true, waiting: [] });
    expect(q.position(61_000)).toBeCloseTo(p.position(61_000));
    q.gone('b', 61_000);
    expect(q.view(61_000)).toMatchObject({ playing: false, pausedFor: 'b' });
  });

  it('never asks to be woken for nothing', () => {
    const p = createPlayback();
    expect(p.nextWake(0)).toBeNull();
    p.join({ id: 'a', name: 'a', person: 'a', plays: true }, 1_000);
    expect(p.nextWake(1_000)).toBeNull();
    p.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'one', title: 'One' }, play: false } }, 1_000);
    expect(p.nextWake(1_000)).toBe(1_000 + TIMES.open);
    p.opened(1, { key: 'one', title: 'One', length: 60 }, 2_000);
    expect(p.nextWake(2_000)).toBeNull();                  // paused: nothing happens by itself
    p.message('a', { t: 'pb.cmd', id: 2, turn: 1, when: 0, cmd: { do: 'play' } }, 3_000);
    p.message('a', { t: 'pb.ready', cue: 1, ready: true }, 3_000);
    expect(p.nextWake(3_000)).toBe(3_000 + 60_000 + TIMES.end);
    p.away('a', 5_000);
    p.gone('a', 35_000);
    expect(p.nextWake(35_000)).toBeNull();
    expect(p.seats()).toEqual([]);
  });

  it('wakes a bounded number of times over a whole film, whatever happens in it', () => {
    const world = new World();
    const p = createPlayback();
    let now = 1_000;
    const ids = ['a', 'b', 'c'];
    for (const id of ids) p.join({ id, name: id, person: id, plays: true }, now);
    p.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'one', title: 'One' } } }, now);
    p.opened(1, { key: 'one', title: 'One', length: 5_000 }, now);
    let wakes = 0;
    for (let i = 0; i < 2_000; i++) {
      const at = p.nextWake(now);
      const step = world.random() * 4_000;
      if (at !== null && at <= now + step) { now = Math.max(now, at); p.wake(now); wakes += 1; expect(p.nextWake(now) === null || p.nextWake(now)! > now).toBe(true); continue; }
      now += step;
      const id = ids[Math.floor(world.random() * 3)]!;
      const what = Math.floor(world.random() * 8);
      if (what < 3) p.message(id, { t: 'pb.ready', cue: p.view(now).cue, ready: world.random() > 0.4, why: 'load' }, now);
      else if (what === 3) p.message(id, { t: 'pb.cmd', id: i, turn: p.view(now).turn, when: now, cmd: { do: 'seek', to: world.random() * 5_000 } }, now);
      else if (what === 4) p.message(id, { t: 'pb.cmd', id: i, turn: p.view(now).turn, when: now, cmd: { do: world.random() > 0.3 ? 'play' : 'pause' } }, now);
      else if (what === 5) p.away(id, now);
      else if (what === 6) p.join({ id, name: id, person: id, plays: world.random() > 0.2 }, now);
      else p.message(id, { t: 'pb.ended', turn: p.view(now).turn }, now);
      const v = p.view(now);
      const at2 = p.position(now);
      expect(at2).toBeGreaterThanOrEqual(0);
      expect(at2).toBeLessThanOrEqual(5_000);
      expect(v.running && (!v.playing || v.over || v.hold !== null || v.waiting.length > 0)).toBe(false);
    }
    expect(wakes).toBeLessThan(1_000);
  });
});
