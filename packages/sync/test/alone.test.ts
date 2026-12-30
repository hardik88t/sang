// Watching alone: the same room inside the page, kept on the device.
import { livingTimers } from '@sang/kit';
import type { Asks } from '@sang/protocol';
import { SITE_RULES } from '@sang/room';
import { RoomClient } from '@sang/room-client';
import { localRoom } from '@sang/room-client/local';
import { describe, expect, it } from 'vitest';
import { connectPlayback, createEngine, createPlaybackClient, makePlayback } from '../src/index.ts';
import { Device, FakePlayer, House, must, World } from '../src/testing/index.ts';

/** What stays on the device when the page goes. */
interface Kept {
  room: Map<string, string>;
  resume: string | null;
}

function open(world: World, kept: Kept = { room: new Map(), resume: null }) {
  const refused: string[] = [];
  const places: Asks['progress.save']['in'][] = [];
  let player: FakePlayer | null = null;
  let turn = -1;
  const timers = livingTimers(world.timers);
  const room = new RoomClient({
    timers,
    memory: {
      get: () => kept.resume,
      set: (resume) => {
        kept.resume = resume;
      },
    },
    connect: localRoom({
      timers,
      parts: [makePlayback],
      who: { account: 'asha', name: 'Asha' },
      config: { id: 'solo', name: 'Solo', site: SITE_RULES, own: {}, maxPeople: null },
      saved: (key) => JSON.parse(kept.room.get(key) ?? 'null') ?? undefined,
      save: (key, value) => void kept.room.set(key, JSON.stringify(value)),
      ask: (async (kind: keyof Asks, input: never) => {
        if (kind === 'progress.save') return void places.push(input);
        const { key, title } = input as Asks['film.open']['in'];
        if (key === 'bad') return { ok: false, text: 'Couldn’t reach that link.' };
        return { ok: true, key, title, kind: 'film', length: 100 };
      }) as never,
    }),
  });
  const client = createPlaybackClient({
    send: (m) => room.send(m),
    local: timers.now,
    refused: (why) => void refused.push(why),
    changed: () => {
      const view = client.view();
      if (view && view.turn !== turn) {
        turn = view.turn;
        player = client.film() ? new FakePlayer(world) : null;
        if (player) player.length = 100;
        engine.use(player, turn);
      } else engine.look();
    },
  });
  const engine = createEngine({ client, timers });
  connectPlayback(room, client, timers);
  room.join();
  return { room, client, refused, places, kept, player: () => must(player) };
}

/** Time in small steps, so that real promises get their turn. */
async function run(world: World, ms: number) {
  for (let i = 0; i < ms; i += 50) {
    for (let n = 0; n < 6; n++) await Promise.resolve();
    world.run(50);
  }
}

describe('watching alone', () => {
  it('plays, seeks and moves on by the room’s rules [Q-389, Q-390]', async () => {
    const world = new World();
    const { client, player } = open(world);
    await run(world, 100);
    client.ask({ do: 'put', item: { key: 'one', title: 'One' }, pos: 30 });
    client.ask({ do: 'add', items: [{ key: 'two', title: 'Two' }] });
    await run(world, 3_000);
    expect(client.view()).toMatchObject({ running: true, waiting: [] });
    expect(player().time).toBeGreaterThan(31.5);
    expect(Math.abs(player().time - client.position())).toBeLessThan(0.1);
    client.press({ do: 'seek', to: 97 });
    await run(world, 6_000);
    expect(client.film()?.key).toBe('two');
  });

  it('says why a film didn’t open, and plays on', async () => {
    const world = new World();
    const { client, refused } = open(world);
    await run(world, 100);
    client.ask({ do: 'put', item: { key: 'one', title: 'One' } });
    await run(world, 1_000);
    client.ask({ do: 'put', item: { key: 'bad', title: 'Bad' } });
    await run(world, 1_000);
    expect(client.film()?.key).toBe('one');
    expect(client.view()?.running).toBe(true);
    expect(refused).toEqual([]); // `room.no` tells it, as in any room
  });

  it('goes on where it was when the page loads again, and after an hour with the page closed', async () => {
    const world = new World();
    const a = open(world);
    await run(world, 100);
    a.client.ask({ do: 'put', item: { key: 'one', title: 'One' } });
    a.client.ask({ do: 'add', items: [{ key: 'two', title: 'Two' }] });
    await run(world, 20_000);
    // The page goes without a word: nothing of it runs any more.
    const kept: Kept = { room: new Map(a.kept.room), resume: a.kept.resume };
    const at = a.client.position();

    const reload = new World();
    reload.timers.advance(world.now - reload.now + 800);
    const b = open(reload, { room: new Map(kept.room), resume: kept.resume });
    await run(reload, 2_500);
    expect(b.client.view()).toMatchObject({ playing: true, running: true });
    expect(b.client.queue()?.items.map((x) => x.key)).toEqual(['two']);
    expect(b.client.position()).toBeGreaterThan(at);
    expect(b.client.position()).toBeLessThan(at + 4);

    const later = new World();
    later.timers.advance(world.now - later.now + 3_600_000);
    const c = open(later, kept);
    await run(later, 2_500);
    expect(c.client.film()?.key).toBe('one');
    // Its place is written down every 15 seconds.
    expect(c.client.position()).toBeGreaterThan(at - 16);
    expect(c.client.position()).toBeLessThan(at + 4);
  });

  it('a computer that slept for an hour goes on at the same second', async () => {
    const world = new World();
    const { client, player } = open(world);
    await run(world, 100);
    client.ask({ do: 'put', item: { key: 'one', title: 'One' } });
    client.ask({ do: 'add', items: [{ key: 'two', title: 'Two' }] });
    await run(world, 10_000);
    const at = player().time;
    world.sleep(3_600_000, player());
    await run(world, 2_000);
    expect(client.film()?.key).toBe('one');
    expect(player().time).toBeGreaterThan(at);
    expect(player().time).toBeLessThan(at + 4);
    expect(player().jumps).toBe(0);
  });

  it('keeps the place when they stop watching', async () => {
    const world = new World();
    const { room, client, places } = open(world);
    await run(world, 100);
    client.ask({ do: 'put', item: { key: 'one', title: 'One' } });
    await run(world, 10_000);
    room.leave();
    expect(places.at(-1)).toMatchObject({ accounts: ['asha'], key: 'one' });
    expect(places.at(-1)?.at).toBeGreaterThan(9);
  });

  it('moves on to a room with what’s on and what comes next [Q-393]', async () => {
    const world = new World();
    const { client } = open(world);
    await run(world, 100);
    expect(client.takeAlong()).toBeNull();
    client.ask({ do: 'put', item: { key: 'one', title: 'One' }, pos: 10 });
    await run(world, 500);
    client.ask({ do: 'add', items: [{ key: 'two', title: 'Two' }] });
    await run(world, 2_000);
    const along = must(client.takeAlong());
    expect(along).toMatchObject({
      item: { key: 'one', title: 'One' },
      play: true,
      queue: { items: [{ key: 'two', title: 'Two' }], earlier: [] },
    });
    const together = new World();
    const house = new House(together);
    const asha = new Device(house, 'asha').come();
    together.run(500);
    asha.client.ask(along);
    together.run(1_000);
    expect(house.on()?.key).toBe('one');
    expect(house.position()).toBeGreaterThan(11.5);
    expect(house.queue().items.map((x) => x.key)).toEqual(['two']);
    expect(house.said).toEqual(['asha put on One', 'asha queued 1 video']);
  });
});
