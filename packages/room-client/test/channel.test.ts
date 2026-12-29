import { FakeTimers } from '@sang/kit';
import { CLOSE } from '@sang/protocol';
import { beforeEach, expect, it, vi } from 'vitest';
import { type ConnectionEvents, EventChannel } from '../src/index.ts';

type Event = { t: 'changed'; n: number };
let timers: FakeTimers;
let lines: { events: ConnectionEvents; closedWith: number | null }[];
let channel: EventChannel<Event>;
const last = () => lines.at(-1) as (typeof lines)[number];

beforeEach(() => {
  timers = new FakeTimers();
  lines = [];
  channel = new EventChannel<Event>({
    timers,
    random: () => 1,
    connect: (events) => {
      const line: (typeof lines)[number] = { events, closedWith: null };
      lines.push(line);
      return {
        send() {},
        close(code) {
          line.closedWith = code;
        },
      };
    },
  });
});

it('is open only while someone listens', () => {
  expect(lines).toHaveLength(0);
  const heard = vi.fn();
  const stop = channel.listen(heard);
  last().events.opened();
  last().events.heard('{"t":"changed","n":1}');
  expect(heard).toHaveBeenCalledExactlyOnceWith({ t: 'changed', n: 1 });
  stop();
  expect(last().closedWith).toBe(CLOSE.left);
  timers.advance(120_000);
  expect(lines).toHaveLength(1);
});

it('comes back after a break and says so, but not after signing out', () => {
  const heard = vi.fn();
  channel.listen(heard);
  last().events.opened();
  last().events.closed(1006);
  timers.advance(1_000);
  last().events.opened();
  expect(heard).toHaveBeenCalledExactlyOnceWith({ t: 'again' });
  timers.advance(120_000); // silent all the time
  expect(lines.length).toBeGreaterThan(2);
  channel.poke();
  const before = lines.length;
  heard.mockClear();
  last().events.closed(CLOSE.signedOut);
  timers.advance(120_000);
  expect(lines).toHaveLength(before);
  expect(heard).toHaveBeenCalledExactlyOnceWith({ t: 'signedOut' });
});
