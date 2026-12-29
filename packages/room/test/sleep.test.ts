import type { RoomIn } from '@sang/protocol';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { TestRoom } from '../src/testing.ts';

// Whatever people do, a room that is put to sleep after every step says the same as one that never sleeps.
type Step =
  | { do: 'join' | 'back' | 'drop' | 'reload' | 'leave' | 'companion' | 'hidden' | 'kick'; who: number }
  | { do: 'wait'; ms: number };

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    do: fc.constantFrom(
      'join',
      'back',
      'drop',
      'reload',
      'leave',
      'companion',
      'hidden',
      'kick',
    ) as fc.Arbitrary<'join'>,
    who: fc.nat(3),
  }),
  fc.record({ do: fc.constant('wait' as const), ms: fc.integer({ min: 1, max: 40_000 }) }),
);
const NAMES = ['ann', 'bob', 'eve', 'ann'];

function play(steps: Step[], sleepy: boolean) {
  const room = new TestRoom({ sleepy, config: { maxPeople: 2 } });
  for (const s of steps) {
    if (s.do === 'wait') {
      room.advance(s.ms);
      continue;
    }
    const name = NAMES[s.who] ?? 'ann';
    if (s.do === 'join') room.join(name, { device: `device ${s.who}` });
    if (s.do === 'kick') room.step((core) => core.kick(name, 20_000));
    const page = room.pages[s.who % Math.max(1, room.pages.length)];
    if (!page) continue;
    if (s.do === 'back') page.connect();
    if (s.do === 'drop') page.drop();
    if (s.do === 'reload') page.drop(1001);
    if (s.do === 'leave') page.leave();
    if (s.do === 'companion') page.say({ t: 'room.companion', on: s.who > 1 } as RoomIn);
    if (s.do === 'hidden') page.say({ t: 'room.hidden', on: s.who > 1 } as RoomIn);
  }
  return room;
}

it('says the same whether or not it slept in between', () =>
  fc.assert(
    fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      const awake = play(steps, false);
      const sleepy = play(steps, true);
      expect(sleepy.pages.map((p) => [p.closed, p.heard])).toEqual(awake.pages.map((p) => [p.closed, p.heard]));
      expect(sleepy.errors).toEqual([]);
    }),
    { numRuns: 300 },
  ));

it('never seats more people than it holds, and forgets everyone who left', () =>
  fc.assert(
    fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      const room = play(steps, true);
      expect(room.core.summary().people.length).toBeLessThanOrEqual(2);
      for (const page of room.pages) page.leave();
      room.advance(60_000);
      expect(room.core.isEmpty()).toBe(true);
      expect(room.wakeAt).toBeNull();
    }),
    { numRuns: 200 },
  ));
