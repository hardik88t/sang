import { FakeTimers } from '@sang/kit';
import type { RoomOut } from '@sang/protocol';
import { CLOSE } from '@sang/protocol';
import { SITE_RULES } from '@sang/room';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Connection, type ConnectionEvents, RoomClient } from '../src/index.ts';
import { localRoom } from '../src/local.ts';

// A network where the test decides what happens.
class Line {
  said: string[] = [];
  closedWith: number | null = null;
  readonly events: ConnectionEvents;
  constructor(events: ConnectionEvents) {
    this.events = events;
  }
  connection: Connection = {
    send: (frame) => void this.said.push(frame),
    close: (code) => {
      this.closedWith = code;
    },
  };
  messages = () => this.said.filter((s) => s !== 'ping').map((s) => JSON.parse(s) as Record<string, unknown>);
  hear = (...messages: RoomOut[]) => this.events.heard(JSON.stringify(messages));
  welcome = (resume = 'secret') =>
    this.hear({
      t: 'welcome',
      id: 'me',
      resume,
      now: 0,
      people: [],
      room: { id: 'r', name: 'Room', rules: SITE_RULES },
    });
}

let timers: FakeTimers;
let lines: Line[];
let kept: string | null;
let client: RoomClient;
const line = () => lines.at(-1) as Line;

beforeEach(() => {
  timers = new FakeTimers();
  lines = [];
  kept = null;
  client = new RoomClient({
    timers,
    random: () => 1,
    device: 'Test',
    memory: {
      get: () => kept,
      set: (value) => {
        kept = value;
      },
    },
    connect: (events) => {
      lines.push(new Line(events));
      return line().connection;
    },
  });
  client.join();
  line().events.opened();
  line().welcome();
});

describe('a page in a room', () => {
  it('says hello, and is here after the welcome', () => {
    expect(line().messages()).toEqual([{ t: 'hello', companion: false, device: 'Test' }]);
    expect(client.status.get()).toEqual({ is: 'here' });
    expect(client.me.get()).toBe('me');
    expect(kept).toBe('secret');
  });

  it('comes back at once as the same person, then waits longer each time', () => {
    const tries: number[] = [];
    for (let i = 0; i < 7; i++) {
      line().events.closed(1006);
      const before = lines.length;
      const from = timers.now();
      while (lines.length === before) timers.advance(100);
      tries.push(timers.now() - from);
    }
    expect(tries).toEqual([100, 500, 1000, 2000, 4000, 8000, 8000]);
    expect(client.status.get().is).toBe('lost');
    line().events.opened();
    expect(line().messages()[0]).toMatchObject({ resume: 'secret' });
    line().welcome();
    expect(client.status.get()).toEqual({ is: 'here' });
  });

  it('sends bytes now or not at all, and hears them', () => {
    const [bytes, sent, heard] = [new Uint8Array([1, 2]), [] as Uint8Array[], [] as Uint8Array[]];
    const stop = client.onBytes((b) => heard.push(b));
    expect(client.sendBytes(bytes)).toBe(false); // this connection takes none
    line().connection.sendBytes = (b) => sent.push(b) > 0;
    expect(client.sendBytes(bytes)).toBe(true);
    line().events.heardBytes?.(bytes);
    stop();
    line().events.heardBytes?.(bytes);
    line().events.closed(1006);
    expect(client.sendBytes(bytes)).toBe(false);
    expect([sent, heard]).toEqual([[bytes], [bytes]]);
  });

  it('gives up on a silent connection within 17 s, though it goes on asking', () => {
    const first = line();
    timers.advance(17_000);
    expect(first.said.filter((s) => s === 'ping').length).toBeGreaterThan(1);
    expect(first.closedWith).toBe(CLOSE.silent);
    expect(lines).toHaveLength(2);
  });

  it('stays while there are answers', () => {
    for (let i = 0; i < 60; i++) {
      timers.advance(1000);
      line().events.heard('pong');
    }
    expect(lines).toHaveLength(1);
  });

  it('looks at once when the page comes back in sight', () => {
    client.setHidden(true);
    client.setHidden(false);
    timers.advance(3000);
    expect(lines).toHaveLength(2);
    line().events.closed(1006);
    client.poke();
    expect(lines).toHaveLength(3);
  });

  it.each([CLOSE.replaced, CLOSE.removed, CLOSE.signedOut, CLOSE.gone, CLOSE.full])(
    'does not try again after %i',
    (code) => {
      line().events.closed(code);
      timers.advance(60_000);
      expect(lines).toHaveLength(1);
      expect(client.status.get()).toEqual({ is: 'ended', code });
      expect(kept).toBe(code === CLOSE.replaced ? 'secret' : null);
    },
  );

  it('delivers what must arrive, once', async () => {
    const said = client.deliver({ t: 'room.companion', on: true });
    const first = line().messages().at(-1) as { cid: string };
    line().events.closed(1006);
    timers.advance(0);
    line().events.opened();
    line().welcome();
    expect(line().messages().at(-1)).toEqual(first);
    line().hear({ t: 'room.ack', cid: first.cid });
    await expect(said).resolves.toBe(true);
    line().events.closed(1006);
    timers.advance(1000);
    line().events.opened();
    line().welcome();
    expect(line().messages()).toHaveLength(1);
  });

  it('drops what is too old, and what the room will never hear', async () => {
    const old = client.deliver({ t: 'room.companion', on: true });
    line().events.closed(1006);
    timers.advance(61_000);
    line().events.opened();
    line().welcome();
    await expect(old).resolves.toBe(false);
    const last = client.deliver({ t: 'room.companion', on: true });
    client.leave();
    await expect(last).resolves.toBe(false);
    await expect(client.deliver({ t: 'room.companion', on: true })).resolves.toBe(false);
  });

  it('says "now or never" things only while connected', () => {
    line().events.closed(1006);
    expect(client.send({ t: 'room.companion', on: true })).toBe(false);
  });

  it('ignores a connection it has given up', () => {
    const first = line();
    timers.advance(17_000);
    first.events.closed(CLOSE.removed);
    first.welcome('other');
    expect(client.status.get().is).toBe('lost');
    expect(kept).toBe('secret');
  });
});

it('watches alone with the same room inside the page', () => {
  const heard = vi.fn();
  const solo = new RoomClient({
    timers,
    connect: localRoom({
      timers,
      parts: [],
      who: { account: 'ann', name: 'ann' },
      config: { id: 'solo', name: 'Solo', site: SITE_RULES, own: {}, maxPeople: null },
      ask: () => Promise.reject(new Error('nothing to ask')),
    }),
  });
  solo.on('room.people', heard);
  solo.join();
  timers.advance(10);
  expect(solo.status.get()).toEqual({ is: 'here' });
  solo.setCompanion(true);
  timers.advance(10);
  expect(heard).toHaveBeenCalledOnce();
  timers.advance(10 * 60_000);
  expect(solo.status.get()).toEqual({ is: 'here' });
  solo.leave();
  expect(solo.status.get()).toEqual({ is: 'ended', code: CLOSE.left });
});
