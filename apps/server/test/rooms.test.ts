import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { CLOSE, routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventually, objectOf, reset, Visitor } from './helpers.ts';
import { Internet } from './internet.ts';

const r = routes.rooms;
let ann: Visitor;
let bob: Visitor;

beforeEach(async () => {
  ann = await new Visitor().signIn('ann');
  bob = await new Visitor().signIn('bob');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

describe('rooms over HTTP', () => {
  it('makes, changes and deletes one', async () => {
    const room = await ann.room('Film night!');
    expect(room).toMatchObject({
      name: 'Film night!',
      visibility: 'unlisted',
      kept: true,
      role: 'owner',
      owner: null,
      people: [],
      playlists: null,
    });
    expect(room.id).toMatch(/^film-night-[a-z0-9]{8}$/);
    const changed = await ann.call(r.change, {
      id: room.id,
      name: 'Later',
      rules: { calls: false, callMax: 4 },
      maxPeople: 3,
    });
    expect(changed).toMatchObject({ name: 'Later', rules: { calls: false, callMax: 4 }, maxPeople: 3 });
    expect((await ann.call(r.change, { id: room.id, rules: { calls: null } })).rules).toEqual({ callMax: 4 });
    await ann.call(r.remove, { id: room.id });
    expect((await ann.raw(r.get, { id: room.id })).status).toBe(404);
  });

  it('holds four when it is new, and never more than the site allows [Q-128] [Q-135]', async () => {
    expect((await ann.room()).maxPeople).toBe(4);
    expect((await ann.room('Small', { maxPeople: 2 })).maxPeople).toBe(2);
    const open = await ann.room('Open', { maxPeople: null });
    expect([open.maxPeople, open.site.maxPeople]).toEqual([null, 20]);
    for (const maxPeople of [1, 2.5, -4, '3', {}])
      expect((await ann.raw(r.change, { id: open.id, maxPeople: maxPeople as number })).status).toBe(400);
    await ann.call(r.change, { id: open.id, maxPeople: 500 });
    expect((await (await ann.enter(open.id)).wait('welcome')).room.rules.maxPeople).toBe(20);
  });

  it('takes rules only as what they are, and keeps the ones it has [Q-121]', async () => {
    const { id } = await ann.room();
    await ann.call(r.change, { id, rules: { chat: false, callMax: 3 } });
    for (const rules of [{ chat: 'no' }, { chat: 1 }, { callMax: 1 }, { callMax: '4' }, { callMax: 9 }, 'off', []])
      expect((await ann.raw(r.change, { id, rules: rules as object })).status, JSON.stringify(rules)).toBe(400);
    expect((await ann.call(r.get, { id })).rules).toEqual({ chat: false, callMax: 3 });
  });

  it('lists yours, the public ones and those you were in [Q-233]', async () => {
    const [mine, open, , visited] = [
      await ann.room('Mine'),
      await bob.room('Open', { visibility: 'public' }),
      await bob.room('Hidden'),
      await bob.room('Visited'),
    ];
    const seat = await ann.enter(visited.id);
    await seat.wait('welcome');
    const listed = await eventually(async () => {
      const { rooms } = await ann.call(r.list, {});
      return rooms.length === 3 && rooms;
    });
    expect(new Set(listed.map((l) => l.id))).toEqual(new Set([mine.id, open.id, visited.id]));
    expect(listed.find((l) => l.id === open.id)).toMatchObject({ owner: 'bob', visibility: 'public' });
    expect((await bob.raw(r.create, { name: 'X', visibility: 'everyone' as 'public' })).status).toBe(400);
  });

  it('says that the list can’t be had when the database doesn’t answer, and shows none [Q-254]', async () => {
    await bob.room('Hidden');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await env.DB.prepare('ALTER TABLE rooms RENAME TO away').run();
    const { status, body } = await ann.raw(r.list, {});
    expect([status, body]).toMatchObject([500, { error: { code: 'broken' } }]);
    expect(JSON.stringify(body)).not.toContain('Hidden');
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('lets nobody but the owner change it, and the admin all but who gets in [Q-126, Q-138]', async () => {
    const room = await ann.room();
    const boss = await new Visitor().signIn('boss', 'admin');
    expect((await bob.raw(r.change, { id: room.id, name: 'Mine now' })).status).toBe(403);
    expect((await bob.raw(r.change, { id: room.id, rules: { chat: false } })).status).toBe(403);
    expect((await bob.raw(r.remove, { id: room.id })).status).toBe(403);
    expect((await boss.raw(r.change, { id: room.id, rules: { chat: false } })).status).toBe(200);
    expect((await boss.raw(r.change, { id: room.id, name: 'Tidied' })).status).toBe(200);
    expect((await boss.raw(r.change, { id: room.id, visibility: 'public' })).status).toBe(403);
    expect((await boss.raw(r.addPerson, { id: room.id, name: 'bob' })).status).toBe(403);
  });

  it('opens a private room only for those added, and says nothing to the rest [Q-234] [Q-237]', async () => {
    const room = await ann.room('Private', { visibility: 'private' });
    expect((await bob.raw(r.get, { id: room.id })).status).toBe(404);
    const refused = await bob.enter(room.id);
    expect(await eventually(() => refused.closed)).toBe(CLOSE.gone);
    expect(await ann.call(r.addPerson, { id: room.id, name: 'bob' })).toEqual({ added: ['bob'] });
    expect(await bob.call(r.get, { id: room.id })).toMatchObject({ role: 'guest', owner: 'ann', added: [] });
    const seat = await bob.enter(room.id);
    await seat.wait('welcome');
    expect(await ann.call(r.removePerson, { id: room.id, name: 'bob' })).toEqual({ added: [] });
    expect(await eventually(() => seat.closed)).toBe(CLOSE.removed);
  });

  it('made private, keeps its owner and whoever was added, and sends out the rest at once [Q-236, Q-239]', async () => {
    const cat = await new Visitor().signIn('cat');
    const room = await ann.room('Film night');
    const [a, b, c] = [await ann.enter(room.id), await bob.enter(room.id), await cat.enter(room.id)];
    for (const seat of [a, b, c]) await seat.wait('welcome');
    await ann.call(r.addPerson, { id: room.id, name: 'bob' });
    await ann.call(r.change, { id: room.id, visibility: 'private' });
    expect(await eventually(() => c.closed)).toBe(CLOSE.removed);
    expect((await a.wait('room.people', (m) => m.people.length === 2)).people.map((p) => p.name)).toEqual([
      'ann',
      'bob',
    ]);
    expect([a.closed, b.closed]).toEqual([null, null]);
    const listed = async (who: Visitor) => (await who.call(r.list, {})).rooms.length;
    expect([await listed(bob), await listed(cat)]).toEqual([1, 0]);
    await ann.call(r.removePerson, { id: room.id, name: 'bob' });
    expect(await eventually(() => b.closed)).toBe(CLOSE.removed);
    expect(await listed(bob)).toBe(0);
  });

  it('blocks someone, who is added again only on purpose [Q-240]', async () => {
    const room = await ann.room();
    const seat = await bob.enter(room.id);
    await seat.wait('welcome');
    expect(await ann.call(r.block, { id: room.id, name: 'bob' })).toEqual({ blocked: ['bob'] });
    expect(await eventually(() => seat.closed)).toBe(CLOSE.removed);
    const refused = await bob.enter(room.id);
    expect(await eventually(() => refused.closed)).toBe(CLOSE.gone);
    expect((await bob.call(r.list, {})).rooms).toEqual([]);
    await ann.call(r.unblock, { id: room.id, name: 'bob' });
    await (await bob.enter(room.id)).wait('welcome');
  });

  it('gives a new link that keeps those who are in', async () => {
    const room = await ann.room();
    const seat = await bob.enter(room.id);
    await seat.wait('welcome');
    const { id } = await ann.call(r.newLink, { id: room.id });
    expect((await seat.wait('room.info')).room.id).toBe(id);
    expect((await bob.raw(r.get, { id: room.id })).status).toBe(404);
    expect((await bob.call(r.list, {})).rooms.map((l) => l.id)).toEqual([id]);
    expect(seat.closed).toBeNull();
  });
});

describe('a room', () => {
  it('sees people come, go and come back as themselves', async () => {
    const room = await ann.room();
    const a = await ann.enter(room.id);
    await a.wait('welcome');
    const b = await bob.enter(room.id, { device: 'Phone' });
    const { id, resume } = await b.wait('welcome');
    await a.wait('room.people', (m) => m.people.length === 2);
    b.ws.close(3000, 'network');
    await a.wait('room.people', (m) => m.people[1]?.away === true);
    const again = await bob.enter(room.id, { resume });
    expect((await again.wait('welcome')).id).toBe(id);
    again.ws.close(CLOSE.left);
    await a.wait('room.people', (m) => m.people.length === 1);
  });

  it('goes on after it slept, with the same connections', async () => {
    const room = await ann.room();
    const a = await ann.enter(room.id);
    await a.wait('welcome');
    const object = await objectOf(room.id);
    await evictDurableObject(object);
    const b = await bob.enter(room.id);
    expect((await b.wait('welcome')).people.map((p) => p.account)).toEqual(['ann', 'bob']);
    await a.wait('room.people', (m) => m.people.length === 2);
    await evictDurableObject(object);
    a.say({ t: 'room.companion', on: true });
    await b.wait('room.people', (m) => m.people[0]?.companion === true);
  });

  it('keeps its name, size and rules through a sleep, and those inside hear of a change [Q-127] [Q-139]', async () => {
    const room = await ann.room();
    const a = await ann.enter(room.id);
    await a.wait('welcome');
    const object = await objectOf(room.id);
    await evictDurableObject(object);
    await ann.call(r.change, { id: room.id, name: 'Later', maxPeople: 3, rules: { chat: false } });
    const now = { name: 'Later', rules: { chat: false, calls: true, maxPeople: 3 } };
    expect((await a.wait('room.info')).room).toMatchObject(now);
    await evictDurableObject(object);
    const b = await bob.enter(room.id);
    expect((await b.wait('welcome')).room).toMatchObject(now);
    b.say({ t: 'chat.say', key: 'one', text: 'hello' });
    await b.wait('room.no', (m) => m.code === 'off');
  });

  it('has a chat, a queue and a film of its own [Q-498]', async () => {
    const [one, two] = [await ann.room('One'), await ann.room('Two')];
    const [a, b] = [await ann.enter(one.id), await bob.enter(two.id)];
    await Promise.all([a.wait('welcome'), b.wait('welcome')]);
    a.say({ t: 'chat.say', key: 'k', text: 'only here' });
    await a.wait('chat.line', (m) => m.line.text === 'only here');
    const film = 'https://films.example/a.mp4';
    new Internet().links.set(film, 200);
    const { videos } = await ann.call(routes.library.add, { links: [film] });
    const item = { key: videos[0]?.key ?? '', title: 'only here' };
    a.say({ t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'add', items: [item] } });
    await a.wait('q.state', (m) => m.items.length === 1);
    a.say({ t: 'q.cmd', id: 2, turn: 0, cmd: { do: 'put', item } });
    await a.wait('pb.film', (m) => m.film !== null);
    const late = await bob.enter(one.id);
    expect((await late.wait('chat.all')).lines.some((l) => l.text === 'only here')).toBe(true);
    b.say({ t: 'chat.say', key: 'k', text: 'and only there' });
    await b.wait('chat.line', (m) => m.line.text === 'and only there');
    expect(JSON.stringify(b.heard)).not.toContain('only here');
    expect(JSON.stringify([a.heard, late.heard])).not.toContain('only there');
  });

  it('answers a ping while it sleeps', async () => {
    const room = await ann.room();
    const a = await ann.enter(room.id);
    await a.wait('welcome');
    await evictDurableObject(await objectOf(room.id));
    const pong = new Promise((done) => a.ws.addEventListener('message', (e) => e.data === 'pong' && done(true)));
    a.ws.send('ping');
    expect(await pong).toBe(true);
  });

  it('holds the seats of connections that were lost while it was down', async () => {
    const room = await ann.room();
    const b = await bob.enter(room.id);
    await b.wait('welcome');
    await evictDurableObject(await objectOf(room.id), { webSockets: 'close' });
    const a = await ann.enter(room.id);
    expect((await a.wait('welcome')).people).toMatchObject([
      { account: 'bob', away: true },
      { account: 'ann', away: false },
    ]);
  });

  it('has nothing to do with another room [Q-498]', async () => {
    const [one, two] = [await ann.room('One'), await ann.room('Two')];
    const [a, b] = [await ann.enter(one.id), await bob.enter(two.id)];
    a.say({ t: 'chat.say', key: 'one', text: 'only here' });
    await a.wait('chat.line', (m) => m.line.text === 'only here');
    b.say({ t: 'chat.say', key: 'two', text: 'only there' });
    await b.wait('chat.line', (m) => m.line.text === 'only there');
    const c = await ann.enter(two.id);
    expect((await c.wait('chat.all')).lines.map((l) => l.text)).toEqual(['bob joined', 'only there', 'ann joined']);
    expect((await c.wait('welcome')).people.map((p) => p.account)).toEqual(['bob', 'ann']);
  });

  it('shows the lobby who is in [Q-158]', async () => {
    const room = await ann.room();
    await (await ann.enter(room.id)).wait('welcome');
    await eventually(async () => (await ann.call(r.get, { id: room.id })).people.includes('ann'));
  });

  it('goes by itself when it is not kept and empty for long enough [Q-158]', async () => {
    const room = await ann.room('Tonight', { kept: false });
    const a = await ann.enter(room.id);
    await a.wait('welcome');
    a.ws.close(CLOSE.left);
    const object = await objectOf(room.id);
    await eventually(() => runInDurableObject(object, (_o, state) => state.storage.kv.get('emptySince')));
    await runDurableObjectAlarm(object);
    expect((await ann.raw(r.get, { id: room.id })).status).toBe(200);
    await runInDurableObject(object, (_o, state) => state.storage.kv.put('emptySince', Date.now() - 16 * 60_000));
    await runDurableObjectAlarm(object);
    expect((await ann.raw(r.get, { id: room.id })).status).toBe(404);
    expect(await env.DB.prepare('SELECT count(*) n FROM rooms').first('n')).toBe(0);
  });

  it('for one evening is on nobody else’s Home, and stays when it is kept after all [Q-158] [Q-232]', async () => {
    const room = await ann.room('Tonight', { kept: false });
    expect(room).toMatchObject({ kept: false, visibility: 'unlisted' });
    const a = await ann.enter(room.id);
    await a.wait('welcome');
    const [here] = await eventually(async () => {
      const { rooms } = await ann.call(r.list, {});
      return rooms[0]?.people.length ? rooms : null;
    });
    expect(here).toMatchObject({ name: 'Tonight', people: ['ann'] });
    expect((await bob.call(r.list, {})).rooms).toEqual([]);

    expect(await ann.call(r.change, { id: room.id, kept: true })).toMatchObject({ kept: true });
    a.ws.close(CLOSE.left);
    const object = await objectOf(room.id);
    await eventually(async () => (await runInDurableObject(object, (_o, state) => state.getWebSockets().length)) === 0);
    await runInDurableObject(object, (_o, state) => state.storage.kv.put('emptySince', Date.now() - 16 * 60_000));
    await runDurableObjectAlarm(object);
    expect((await ann.raw(r.get, { id: room.id })).status).toBe(200);
  });

  it('for one evening that nobody ever came into goes when its owner makes another a day later', async () => {
    const [never, inUse, kept] = [
      await ann.room('Never', { kept: false }),
      await ann.room('In use', { kept: false }),
      await ann.room('Kept'),
    ];
    const other = await bob.room('Bob’s', { kept: false });
    await env.DB.prepare('UPDATE rooms SET used_at = used_at - 90000000').run();
    await env.DB.prepare(`UPDATE rooms SET now = '{"people":["ann"],"film":null}' WHERE link = ?`).bind(inUse.id).run();
    await ann.room('New');
    const there = async (who: Visitor, id: string) => (await who.raw(r.get, { id })).status;
    expect([await there(ann, never.id), await there(ann, inUse.id), await there(ann, kept.id)]).toEqual([
      404, 200, 200,
    ]);
    expect(await there(bob, other.id)).toBe(200);
  });

  it('ends the connections of a session that ended', async () => {
    const room = await ann.room();
    const a = await ann.enter(room.id);
    const b = await bob.enter(room.id);
    await b.wait('welcome');
    await (await objectOf(room.id)).endSockets({ account: 'ann' });
    expect(await eventually(() => a.closed)).toBe(CLOSE.signedOut);
    await b.wait('room.people', (m) => m.people.length === 1);
  });
});
