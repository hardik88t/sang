import { type QueueCommand, routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, type Seat, Visitor } from '../helpers.ts';
import { Internet } from '../internet.ts';

// A film that is on or next in a room is open to whoever is in that room now, as long as whoever brought it may open
// it themselves. Keys aren't secret: a queue shows them, and so does a history.

const { films, library, rooms } = routes;
// Not one from Drive or YouTube: seeing those puts them in one's own Library.
const FILM = 'https://films.example/a.mp4';
let ann: Visitor;
let ben: Visitor;
let key: string;
beforeEach(async () => {
  new Internet().links.set(FILM, 200);
  ann = await new Visitor().signIn('ann');
  ben = await new Visitor().signIn('ben');
  key = (await ann.call(library.add, { links: [FILM] })).videos[0]?.key ?? '';
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const status = async (who: Visitor, room?: string) =>
  (await who.raw(films.open, { key, ...(room ? { room } : {}) })).status;
let asked = 0;
async function say(seat: Seat, cmd: QueueCommand) {
  await seat.wait('welcome');
  const id = ++asked;
  seat.say({ t: 'q.cmd', id, turn: 0, cmd });
  await seat.wait('pb.ack', (m) => m.id === id);
}
const item = () => ({ key, title: 'x' });

describe('a private film in a room', () => {
  it.each(['add', 'put'] as const)(
    'opens for everyone inside when who may open it does “%s”, and for nobody outside',
    async (how) => {
      const { id } = await ann.room();
      const eve = await new Visitor().signIn('eve');
      expect(await status(ben, id)).toBe(404);
      await (await ben.enter(id)).wait('welcome');
      expect(await status(ben, id)).toBe(404);
      await say(await ann.enter(id), how === 'add' ? { do: how, items: [item()] } : { do: how, item: item() });
      expect(await status(ben, id)).toBe(200);
      expect(await status(ben)).toBe(404);
      expect(await status(eve, id)).toBe(404);
    },
  );

  it.each(['user', 'admin'] as const)(
    'stays shut to a %s who only names it, in their own room or in hers',
    async (role) => {
      const eve = await new Visitor().signIn('eve', role);
      for (const { id } of [await eve.room(), await ann.room()]) {
        const seat = await eve.enter(id);
        await say(seat, { do: 'add', items: [item()] });
        expect((await seat.wait('q.state', (m) => m.items.length === 1)).items[0]?.by.account).toBe('eve');
        expect(await status(eve, id)).toBe(404);
        await say(seat, { do: 'put', item: item() });
        expect(await status(eve, id)).toBe(404);
      }
    },
  );

  it('is open while its owner is out of the room, and no longer than they have it', async () => {
    const { id } = await ann.room();
    const hers = await ann.enter(id);
    await (await ben.enter(id)).wait('welcome');
    await say(hers, { do: 'add', items: [item()] });
    hers.ws.close(1000);
    expect(await status(ben, id)).toBe(200);
    await ann.call(library.remove, { keys: [key] });
    expect(await status(ben, id)).toBe(404);
  });

  it('shuts to someone who is sent out', async () => {
    const { id } = await ann.room();
    await (await ben.enter(id)).wait('welcome');
    await say(await ann.enter(id), { do: 'add', items: [item()] });
    expect(await status(ben, id)).toBe(200);
    await ann.call(rooms.kick, { id, name: 'ben' });
    expect(await status(ben, id)).toBe(404);
  });
});
