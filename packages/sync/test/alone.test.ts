import { describe, expect, it } from 'vitest';
import { createAlone, createEngine, createPlaybackClient, createPlayback, type SavedPlayback } from '../src';
import { FakePlayer, World } from './world';

function setup(saved: SavedPlayback | null = null) {
  const world = new World();
  world.now = 5_000;
  const player = new FakePlayer(world);
  player.length = 100;
  const refused: string[] = [];
  let kept: SavedPlayback | null = null;
  const client = createPlaybackClient({
    send: (m) => alone.send(m), local: () => world.now, refused: (w) => refused.push(w),
    changed: () => { const v = client.view(); if (v) engine.use(client.film() ? player : null, v.turn); engine.look(); },
  });
  const timers = { setTimer: (fn: () => void, ms: number) => world.in(ms, fn), clearTimer: (j: unknown) => world.cancel(j) };
  const engine = createEngine({ client, local: () => world.now, ...timers });
  const alone = createAlone({
    receive: (m) => client.receive(m), now: () => world.now, ...timers, save: (s) => { kept = JSON.parse(JSON.stringify(s)); },
    open: (item) => (item.key === 'bad' ? Promise.reject(new Error('That link refused.')) : Promise.resolve({ ...item, length: 100 })),
  }, saved);
  alone.start();
  client.connected();
  const run = async (ms: number) => { for (let i = 0; i < ms; i += 50) { await Promise.resolve(); await Promise.resolve(); world.run(50); } };
  return { world, player, client, alone, refused, run, kept: () => kept };
}

describe('watching alone', () => {
  it('plays, seeks and moves on by the room’s rules', async () => {
    const s = setup();
    s.client.ask({ do: 'put', item: { key: 'one', title: 'One' }, pos: 30 });
    s.client.ask({ do: 'add', items: [{ key: 'two', title: 'Two' }] });
    await s.run(3_000);
    expect(s.client.view()).toMatchObject({ running: true, waiting: [] });
    expect(s.player.time).toBeGreaterThan(31.5);
    expect(Math.abs(s.player.time - s.client.position())).toBeLessThan(0.1);
    s.client.press({ do: 'seek', to: 97 });
    await s.run(5_000);
    expect(s.client.film()?.key).toBe('two');
  });

  it('says why a film didn’t open, and plays on', async () => {
    const s = setup();
    s.client.ask({ do: 'put', item: { key: 'one', title: 'One' } });
    await s.run(1_000);
    s.client.ask({ do: 'put', item: { key: 'bad', title: 'Bad' } });
    await s.run(1_000);
    expect(s.refused).toEqual(['That link refused.']);
    expect(s.client.film()?.key).toBe('one');
    expect(s.client.view()?.running).toBe(true);
  });

  it('is where it was after the page was closed for an hour', async () => {
    const a = setup();
    a.client.ask({ do: 'put', item: { key: 'one', title: 'One' } });
    await a.run(20_000);
    const kept = a.alone.snapshot();
    const at = a.player.time;
    a.alone.stop();
    const b = setup({ ...kept, line: { ...kept.line, at: -3_600_000 } });
    await b.run(500);
    expect(b.client.position()).toBeGreaterThan(at - 0.1);
    expect(b.client.position()).toBeLessThan(at + 1);
    await b.run(2_000);
    expect(b.client.view()?.running).toBe(true);
  });

  it('moves on to a room with what’s on and what comes next', async () => {
    const s = setup();
    s.client.ask({ do: 'put', item: { key: 'one', title: 'One' }, pos: 10 });
    await s.run(500);
    s.client.ask({ do: 'add', items: [{ key: 'two', title: 'Two' }] });
    await s.run(2_000);
    const along = s.alone.takeAlong()!;
    expect(along).toMatchObject({ do: 'put', item: { key: 'one', title: 'One' }, play: true, queue: { items: [{ key: 'two', title: 'Two' }], earlier: [] } });
    const room = createPlayback();
    room.join({ id: 'a', name: 'Asha', person: 'a', plays: true }, 1_000);
    room.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: along }, 1_000);
    room.opened(1, { key: 'one', title: 'One', length: 100 }, 1_200);
    expect(room.position(1_200)).toBeGreaterThan(11.5);
    expect(room.queue().items.map((x) => x.key)).toEqual(['two']);
    expect([room.has('one'), room.has('two'), room.has('three')]).toEqual([true, true, false]);
  });
});

describe('a device that can’t play the film', () => {
  it('is named, and nobody waits for it', () => {
    const p = createPlayback();
    for (const id of ['a', 'b']) p.join({ id, name: id, person: id, plays: true }, 1_000);
    p.message('a', { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'one', title: 'One' } } }, 1_000);
    p.opened(1, { key: 'one', title: 'One', length: 100 }, 1_000);
    p.message('a', { t: 'pb.ready', cue: 1, ready: true }, 1_100);
    expect(p.view(1_100)).toMatchObject({ running: false, unable: [] });
    p.message('b', { t: 'pb.ready', cue: 1, ready: false, why: 'no' }, 1_200);
    expect(p.view(1_200)).toMatchObject({ running: true, waiting: [], unable: [{ id: 'b', name: 'b' }] });
  });
});
