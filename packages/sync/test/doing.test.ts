// How the film goes on each device: who hears of it, and when.
import type { Doing } from '@sang/protocol';
import { TestRoom } from '@sang/room/testing';
import { describe, expect, it } from 'vitest';
import { makeDoing } from '../src/room/doing.ts';

describe.each([
  ['awake', false],
  ['asleep after every step', true],
])('how the film goes on each device, %s', (_, sleepy) => {
  function setup() {
    const room = new TestRoom({ parts: [makeDoing], sleepy });
    const [ann, bob] = [room.join('ann'), room.join('bob')];
    const say = (doing: Doing) => bob.say({ t: 'doing.mine', doing });
    return { room, ann, bob, say, id: bob.last('welcome')?.id ?? '' };
  }
  const WEAK: Doing = { turn: 1, pct: 40, slow: 'load', weak: true };

  it('tells everyone what changed, and whoever comes in all of it', () => {
    const { room, ann, say, id } = setup();
    ann.clear();
    say(WEAK);
    expect(ann.heard).toEqual([{ t: 'doing.all', of: { [id]: WEAK } }]);
    say(WEAK);
    expect(ann.heard).toHaveLength(1);
    expect(room.join('cleo').last('doing.all')?.of).toEqual({ [id]: WEAK });
  });

  it('a phone beside the screen plays no film, so it has nothing to say about one', () => {
    const { ann, bob, say } = setup();
    say(WEAK);
    bob.say({ t: 'room.companion', on: true });
    expect(ann.last('doing.all')?.of).toEqual({});
  });
});
