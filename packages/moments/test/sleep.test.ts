import type { RoomIn } from '@sang/protocol/room';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { filmNight } from './fixture.ts';

// Whatever is said, a room that is put to sleep after every step says the same as one that never sleeps.
const who = fc.nat(2);
const message: fc.Arbitrary<RoomIn> = fc.oneof(
  fc.record({
    t: fc.constant('chat.say' as const),
    key: fc.constantFrom('a', 'b', 'c', 'd'),
    text: fc.constantFrom('hi', '.', ' '),
  }),
  fc.record({
    t: fc.constant('chat.react' as const),
    id: fc.constantFrom('1', '3', '5'),
    emoji: fc.constantFrom('🔥', '❤️', 'x'),
  }),
  fc.record({
    t: fc.constant('react.send' as const),
    emoji: fc.constantFrom('🔥', '😂'),
    size: fc.constantFrom(1 as const, 3 as const),
    key: fc.constant('k'),
  }),
  fc.record({ t: fc.constant('call.join' as const), mic: fc.boolean(), cam: fc.boolean(), video: fc.boolean() }),
  fc.record({ t: fc.constant('call.leave' as const) }),
  fc.record({
    t: fc.constant('call.set' as const),
    what: fc.constantFrom('mic' as const, 'cam' as const),
    on: fc.boolean(),
  }),
  fc.record({
    t: fc.constant('call.off' as const),
    id: fc.constantFrom('id1', 'id3', 'id5'),
    what: fc.constant('mic' as const),
  }),
);
const step = fc.oneof(
  fc.record({ who, say: message }),
  fc.record({ who, do: fc.constantFrom('drop' as const, 'back' as const, 'leave' as const) }),
  fc.record({ rules: fc.record({ calls: fc.boolean(), chat: fc.boolean() }) }),
  fc.record({ wait: fc.integer({ min: 1, max: 40_000 }) }),
);

type Step = typeof step extends fc.Arbitrary<infer S> ? S : never;

function play(steps: Step[], sleepy: boolean) {
  const room = filmNight({ sleepy });
  const pages = ['asha', 'ben', 'asha'].map((name, i) => room.join(name, { device: `${i}` }));
  for (const s of steps) {
    if ('wait' in s) room.advance(s.wait);
    else if ('rules' in s) room.configure({ own: s.rules });
    else {
      const page = pages[s.who];
      if ('say' in s) page?.say(s.say);
      else if (s.do === 'back') page?.connect();
      else if (s.do === 'drop') page?.drop();
      else page?.leave();
    }
  }
  return room;
}

it('says the same whether or not it slept in between', () =>
  fc.assert(
    fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      const [awake, sleepy] = [play(steps, false), play(steps, true)];
      expect(sleepy.pages.map((p) => p.heard)).toEqual(awake.pages.map((p) => p.heard));
      expect([...awake.errors, ...sleepy.errors]).toEqual([]);
    }),
    { numRuns: 200 },
  ));
