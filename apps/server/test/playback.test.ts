import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answers } from '../src/rooms/asks.ts';
import { eventually, objectOf, reset, type Seat, Visitor } from './helpers.ts';

let ann: Visitor;
let bob: Visitor;
beforeEach(async () => {
  vi.spyOn(answers, 'film.open').mockImplementation(async (_env, { key, title = '' }) => {
    await scheduler.wait(20);
    return { ok: true, key, title, kind: 'film', length: 600 };
  });
  ann = await new Visitor().signIn();
  bob = await new Visitor().signIn();
});
afterEach(() => {
  vi.restoreAllMocks();
  return reset();
});

/** Puts a film on and has everyone say they are ready for it. */
async function putOn(...seats: Seat[]) {
  const [first] = seats as [Seat];
  await first.wait('pb.state');
  first.say({ t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'url:x', title: 'Harbour' } } });
  for (const seat of seats) {
    const { cue } = await seat.wait('pb.state', (m) => m.turn === 1);
    seat.say({ t: 'pb.ready', cue, ready: true });
  }
  for (const seat of seats) await seat.wait('pb.state', (m) => m.running);
}

it('plays a film for everyone, also after the room slept', async () => {
  const room = await ann.room();
  const [a, b] = [await ann.enter(room.id), await bob.enter(room.id)];
  await putOn(a, b);
  const before = await b.wait('pb.state');
  await evictDurableObject(await objectOf(room.id));
  b.say({ t: 'pb.cmd', id: 2, turn: 1, when: Date.now(), cmd: { do: 'pause' } });
  const after = await a.wait('pb.state', (m) => m.turn === 1 && !m.playing);
  expect(after).toMatchObject({ turn: 1, cue: before.cue, running: false });
  expect(after.pos).toBeGreaterThanOrEqual(0);
  expect(after.pos).toBeLessThan(10);
});

it('tells the lobby what plays, though the film opened only after a while', async () => {
  const room = await ann.room('Open', { visibility: 'public' });
  const seat = await ann.enter(room.id);
  await seat.wait('pb.state');
  seat.say({ t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'url:x', title: 'Harbour' } } });
  await seat.wait('pb.film', (m) => m.film !== null);
  // Nothing is said to the room from here on: only its own alarm brings the news.
  const object = await objectOf(room.id);
  const at = await runInDurableObject(object, (_room, state) => state.storage.getAlarm());
  expect(at).not.toBeNull();
  expect((at as number) - Date.now()).toBeLessThan(5_000);
  await runInDurableObject(object, (_room, state) => {
    const last = state.storage.kv.get<{ text: string; at: number }>('lobby');
    state.storage.kv.put('lobby', { ...last, at: 0 });
  });
  await runDurableObjectAlarm(object);
  await eventually(async () => {
    const { rooms } = await bob.call(routes.rooms.list, {});
    return rooms[0]?.film?.title === 'Harbour';
  });
});

it('goes on with a finished copy at the same place', async () => {
  const room = await ann.room();
  const seat = await ann.enter(room.id);
  await putOn(seat);
  const object = await objectOf(room.id);
  await object.renewFilm({ key: 'url:other', title: 'Another', kind: 'film', version: '2', length: 600 });
  await object.renewFilm({ key: 'url:x', title: 'Harbour', kind: 'film', version: '2', length: 600 });
  const { turn } = await seat.wait('pb.film', (m) => m.film?.version === '2');
  expect(turn).toBe(1);
  expect(await seat.wait('pb.state', (m) => m.cue === 2)).toMatchObject({ playing: true });
});

it('keeps how far someone got when they leave', async () => {
  const keep = vi.spyOn(answers, 'progress.save');
  const room = await ann.room();
  const seat = await ann.enter(room.id);
  await putOn(seat);
  seat.say({ t: 'pb.cmd', id: 2, turn: 1, when: Date.now(), cmd: { do: 'seek', to: 300 } });
  await seat.wait('pb.state', (m) => m.pos === 300);
  seat.ws.close(4000);
  expect(await eventually(() => keep.mock.lastCall?.[1])).toMatchObject({
    accounts: [ann.name],
    key: 'url:x',
    at: 300,
    length: 600,
  });
});
