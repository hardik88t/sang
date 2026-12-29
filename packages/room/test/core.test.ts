import type { RoomIn, RoomOut } from '@sang/protocol';
import { CLOSE, HOLD_MS, RELOAD_HOLD_MS } from '@sang/protocol';
import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import type { MakePart } from '../src/index.ts';
import { SITE_RULES } from '../src/rules.ts';
import { TestPage, TestRoom, type TestRoomOptions } from '../src/testing.ts';

// A part with one number everybody can raise. It also writes down what it was told.
type Said = { t: 'n.add'; by: number };
const log: string[] = [];
const makeCounter: MakePart = (ctx) => {
  let n = 0;
  return {
    name: 'counter',
    accepts: { 'n.add': z.object({ by: z.number() }), 'n.break': z.object({}) },
    restore: (saved) => {
      n = (saved as number | undefined) ?? 0;
    },
    snapshot: () => n,
    join: (m) => void log.push(`join ${m.account}`),
    back: (m) => void log.push(`back ${m.account}`),
    away: (m) => void log.push(`away ${m.account}`),
    leave: (m, why) => void log.push(`${why} ${m.account}`),
    greet: () => [{ t: 'n.is', n } as unknown as RoomOut],
    message(_from, message) {
      if (message.t === 'n.break') throw new Error('broken');
      n += (message as Said).by;
      ctx.changed();
      ctx.send('all', { t: 'n.is', n } as unknown as RoomOut);
    },
  };
};
const add = (by: number) => ({ t: 'n.add', by }) as unknown as RoomIn;
const numbers = (page: { heard: RoomOut[] }) =>
  page.heard.filter((m) => (m.t as string) === 'n.is').map((m) => (m as unknown as { n: number }).n);

const make = (options: TestRoomOptions = {}) => {
  log.length = 0;
  return new TestRoom({ parts: [makeCounter], ...options });
};

// Every one of these holds whether or not the room is put to sleep after each step.
describe.each([false, true])('a room (asleep between steps: %s)', (sleepy) => {
  it('welcomes with everything in one go, and tells the others', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    ann.say(add(2));
    const bob = room.join('bob', { device: 'Chrome on Android' });

    expect(bob.heard.map((m) => m.t)).toEqual(['welcome', 'n.is']);
    expect(numbers(bob)).toEqual([2]);
    expect(bob.last('welcome')?.people.map((p) => p.account)).toEqual(['ann', 'bob']);
    expect(ann.last('room.people')?.people[1]).toMatchObject({
      account: 'bob',
      device: 'Chrome on Android',
      away: false,
    });
  });

  it('keeps the seat of a broken connection, and gives it back [Q-131]', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    const bob = room.join('bob');
    const id = bob.id;
    bob.drop();
    expect(ann.last('room.people')?.people[1]).toMatchObject({ id, away: true });
    room.advance(HOLD_MS - 5_000);
    bob.connect();
    expect(bob.id).toBe(id);
    expect(ann.last('room.people')?.people[1]).toMatchObject({ id, away: false });
    expect(log).toEqual(['join ann', 'join bob', 'away bob', 'back bob']);
  });

  it('gives a seat up after the hold, and not before [Q-131]', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    room.join('bob').drop();
    room.advance(HOLD_MS - 1);
    expect(ann.last('room.people')?.people).toHaveLength(2);
    room.advance(1);
    expect(ann.last('room.people')?.people).toHaveLength(1);
    expect(log.at(-1)).toBe('gone bob');
  });

  it('lets someone go at once when they leave, and soon when their page goes away [Q-132]', () => {
    const room = make({ sleepy });
    room.join('ann').leave();
    expect(log.at(-1)).toBe('left ann');
    room.join('bob').drop(1001);
    expect(log.at(-1)).toBe('away bob');
    room.advance(RELOAD_HOLD_MS);
    expect(log.at(-1)).toBe('left bob');
    expect(room.core.isEmpty()).toBe(true);
  });

  it('closes the older connection when the same person comes back on a newer one', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    const { id, resume } = ann.last('welcome') ?? { id: '', resume: '' };
    const other = room.join('ann', { resume });
    expect(other.id).toBe(id);
    expect(ann.closed).toBe(CLOSE.replaced);
    expect(other.last('welcome')?.people).toHaveLength(1);
  });

  it('keeps a page on its newest connection when an older one, given up on, comes through late', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    const hello = JSON.stringify({ t: 'hello', resume: ann.last('welcome')?.resume });
    const late = new TestPage(room, 'ann');
    const held = room.connect(late, 'ann');
    room.advance(1_000);
    const now = room.join('ann', { resume: ann.last('welcome')?.resume });
    room.from(held, { say: hello });
    expect(late.closed).toBe(CLOSE.silent);
    expect(now.closed).toBeNull();
    room.join('bob');
    expect(now.last('room.people')?.people.map((p) => p.away)).toEqual([false, false]);
  });

  it("gives nobody else's seat to someone who knows its secret", () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    const bob = room.join('bob', { resume: ann.last('welcome')?.resume });
    expect(bob.id).not.toBe(ann.id);
    expect(ann.closed).toBeNull();
  });

  it('is one person on two devices, and a page opened again takes the place of the closed one', () => {
    const room = make({ sleepy });
    room.join('ann', { device: 'phone' });
    const laptop = room.join('ann', { device: 'laptop' });
    expect(laptop.last('welcome')?.people).toHaveLength(2);
    expect(room.core.summary().people).toEqual(['ann']);
    laptop.drop();
    const again = room.join('ann', { device: 'laptop' });
    expect(again.last('welcome')?.people.map((p) => [p.device, p.away])).toEqual([
      ['phone', false],
      ['laptop', false],
    ]);
  });

  it('counts people, not devices, when it is full [Q-129] [Q-130]', () => {
    const room = make({ sleepy, config: { maxPeople: 2 } });
    room.join('ann', { device: 'phone' });
    room.join('ann', { device: 'laptop' });
    room.join('bob').drop();
    expect(room.join('eve').closed).toBe(CLOSE.full);
    room.advance(HOLD_MS);
    expect(room.join('eve').closed).toBeNull();
  });

  it('takes a repeated message once', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    ann.say({ ...add(1), cid: 'a' });
    ann.drop();
    ann.connect();
    ann.say({ ...add(1), cid: 'a' }, { ...add(1), cid: 'b' });
    expect(numbers(ann).at(-1)).toBe(2);
    expect(ann.all('room.ack').map((a) => a.cid)).toEqual(['a', 'a', 'b']);
  });

  it('notices a phone that went silent, and gives a hidden page longer', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    const bob = room.join('bob');
    ann.say({ t: 'room.hidden', on: true });
    ann.silent = true;
    bob.silent = true;
    room.advance(25_000);
    expect(bob.closed).toBe(CLOSE.silent);
    expect(ann.closed).toBeNull();
    room.advance(6 * 60_000);
    expect(ann.closed).toBe(CLOSE.silent);
  });

  it('sends people away, for a while or for good [Q-507]', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    const bob = room.join('bob');
    room.step((core) => core.kick('bob', 60_000));
    expect(bob.closed).toBe(CLOSE.removed);
    expect(log.at(-1)).toBe('removed bob');
    bob.connect();
    expect(bob.closed).toBe(CLOSE.removed);
    room.advance(60_000);
    bob.connect();
    expect(bob.closed).toBeNull();
    room.step((core) => core.only(() => false, CLOSE.gone));
    expect([ann.closed, bob.closed]).toEqual([CLOSE.gone, CLOSE.gone]);
  });

  it('tells everyone about new rules, and only when they are new', () => {
    const room = make({ sleepy });
    const ann = room.join('ann');
    ann.clear();
    room.configure({ own: { calls: false } });
    expect(ann.last('room.info')?.room.rules).toMatchObject({ calls: false, chat: true });
    room.configure({ own: { calls: false } });
    expect(ann.all('room.info')).toHaveLength(1);
  });

  it('sends nobody out when it gets smaller, and everyone sees its new name and size [Q-133, Q-134]', () => {
    const room = make({ sleepy });
    const [ann, bob, eve] = [room.join('ann'), room.join('bob'), room.join('eve')];
    room.configure({ name: 'Small', maxPeople: 2 });
    for (const page of [ann, bob, eve]) {
      expect(page.closed).toBeNull();
      expect(page.last('room.info')?.room).toMatchObject({ name: 'Small', rules: { maxPeople: 2 } });
    }
    eve.drop();
    eve.connect();
    expect(eve.closed).toBeNull();
    eve.leave();
    expect(room.join('eve').closed).toBe(CLOSE.full);
    // Whatever the room says, the site's own limit counts.
    room.configure({ maxPeople: 9, site: { ...SITE_RULES, maxPeople: 2 } });
    expect(room.join('kim').closed).toBe(CLOSE.full);
  });

  it('closes a connection that never says hello', () => {
    const room = make({ sleepy });
    const page = room.join('ann');
    page.leave();
    room.connect(page, 'ann');
    room.advance(30_000);
    expect(page.closed).toBe(CLOSE.silent);
  });
});

describe('what a page may say', () => {
  it('refuses what it does not know, and goes on [Q-142] [Q-143]', () => {
    const room = make();
    const ann = room.join('ann');
    for (const frame of ['{', '3', '{"t":"nope"}', '{"t":"n.add","by":"x"}', JSON.stringify('x'.repeat(70_000))]) {
      ann.clear();
      ann.raw(frame);
      expect(ann.heard, frame.slice(0, 40)).toMatchObject([{ t: 'room.no', code: 'bad_message' }]);
    }
    ann.say(add(1));
    expect(numbers(ann)).toEqual([1]);
  });

  it('survives a part that fails', () => {
    const room = make();
    const ann = room.join('ann');
    ann.raw('{"t":"n.break"}');
    ann.say(add(1));
    expect(numbers(ann).at(-1)).toBe(1);
    expect(room.errors).toHaveLength(1);
  });

  it('throws a flood away, and closes a connection that goes on [Q-146]', () => {
    const room = make();
    const ann = room.join('ann');
    for (let i = 0; i < 250; i++) ann.say(add(1));
    expect(numbers(ann).at(-1)).toBe(199); // 200, one of them the hello
    expect(ann.closed).toBeNull();
    for (let i = 0; i < 200; i++) ann.say(add(1));
    expect(ann.closed).toBe(CLOSE.tooMuch);
  });

  it('passes bytes to the parts, at the pace of a voice, and keeps nothing for them', () => {
    const got: string[] = [];
    const echo: MakePart = (ctx) => ({
      name: 'echo',
      accepts: {},
      restore() {},
      snapshot: () => null,
      message() {},
      bytes(from, bytes) {
        got.push(`${from.account} ${bytes.length}`);
        for (const { id } of ctx.members()) if (id !== from.id) ctx.sendBytes(id, bytes);
      },
    });
    const room = make({ parts: [echo] });
    const [ann, bob] = [room.join('ann'), room.join('bob')];
    const { saves } = room;
    ann.sayBytes(new Uint8Array([1, 2, 3]));
    ann.sayBytes(new Uint8Array(1_001));
    expect([got, bob.heardBytes, ann.heardBytes]).toEqual([['ann 3'], [new Uint8Array([1, 2, 3])], []]);
    for (let i = 0; i < 500; i++) ann.sayBytes(new Uint8Array(1));
    expect(got).toHaveLength(60);
    room.advance(500);
    for (let i = 0; i < 500; i++) ann.sayBytes(new Uint8Array(1));
    expect(got).toHaveLength(90);
    expect([ann.closed, room.saves]).toEqual([null, saves]);
  });
});

it('is not woken without end by a part that never moves on', () => {
  const room = make({
    parts: [() => ({ name: 'stuck', accepts: {}, restore() {}, snapshot: () => 0, message() {}, nextWake: () => 5 })],
  });
  room.step((core) => core.wake());
  expect(room.wakeAt).toBe(room.timers.now() + 1000);
});

it('lets an empty room sleep', () => {
  const room = make();
  const ann = room.join('ann');
  expect(room.wakeAt).not.toBeNull();
  ann.leave();
  expect(room.wakeAt).toBeNull();
});
