import { playbackAccepts, queueAccepts } from '@sang/protocol';
import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import { createFollower, createReadiness, createRoomClock, type Order, YOUTUBE } from '../src/index.ts';

describe('the room’s clock', () => {
  it('trusts the quickest answer, and a newer one once that has grown old', () => {
    let t = 0;
    const clock = createRoomClock(() => t);
    const answer = (at: number, rtt: number, room: number) => {
      t = at + rtt;
      clock.answered(at, room);
    };
    expect(clock.error()).toBe(Number.POSITIVE_INFINITY);
    answer(0, 40, 1_020);
    expect(clock.now() - t).toBe(1_000);
    answer(1_000, 900, 2_800); // slow, and uneven
    expect(clock.now() - t).toBe(1_000);
    answer(2_000_000, 60, 2_001_130); // half an hour later: clocks drift
    expect(clock.now() - t).toBe(1_100);
  });
  it('keeps its good answers while a film fills the line and every new one is late', () => {
    let t = 0;
    const clock = createRoomClock(() => t);
    clock.answered(-40, 980);
    for (let i = 1; i <= 60; i++) {
      t = i * 1_000;
      clock.answered(t - 600, t + 1_000 - 500); // half a second of it on the way back
    }
    expect(Math.abs(clock.now() - t - 1_000)).toBeLessThan(5);
  });
  it('guesses from what the room stamped until it has asked', () => {
    let t = 500;
    const clock = createRoomClock(() => t);
    clock.heard(9_400);
    t = 600;
    clock.heard(9_550);
    expect(clock.now()).toBe(9_550);
    clock.answered(600, 9_600);
    expect(clock.now()).toBe(9_600);
  });
});

describe('what the room reads', () => {
  const read = (m: { t: string }) => {
    const schema = { ...playbackAccepts, ...queueAccepts }[m.t as 'pb.cmd'];
    return z.safeParse(schema, m);
  };
  const cmd = (what: unknown) => ({ t: 'pb.cmd', id: 1, turn: 0, when: 0, cmd: what });
  const queue = (what: unknown) => ({ t: 'q.cmd', id: 1, turn: 0, cmd: what });

  it('takes only what makes sense [Q-142, Q-519]', () => {
    for (const bad of [
      { t: 'pb.cmd' },
      cmd({ do: 'seek', to: Number.NaN }),
      cmd({ do: 'seek', to: -4 }),
      cmd({ do: 'rate', rate: 40 }),
      cmd({ do: 'explode' }),
      { ...cmd({ do: 'play' }), id: 1.5 },
      { t: 'pb.ready', cue: '1', ready: true },
      { t: 'pb.ready', cue: 1, ready: false, why: '<b>' },
      { t: 'pb.length', turn: 1, secs: Number.POSITIVE_INFINITY },
      { t: 'pb.length', turn: 1, secs: 0 },
      queue({ do: 'put', item: { key: 'shared:someone', title: '' } }),
      queue({ do: 'remove', item: {} }),
      queue({ do: 'add', items: [] }),
      { t: 'pb.time', a: 'now' },
    ])
      expect([bad, read(bad).success]).toEqual([bad, false]);
    expect(read(cmd({ do: 'rate', rate: 1.5 })).success).toBe(true);
  });
  it('tidies what people typed, and drops what it doesn’t know', () => {
    expect(read(queue({ do: 'put', item: { key: 'yt:x', title: ' a\n b ', evil: 1 } })).data).toEqual({
      id: 1,
      turn: 0,
      cmd: { do: 'put', item: { key: 'yt:x', title: 'a b' } },
    });
  });
});

describe('saying when it’s ready', () => {
  const ok = { canPlay: true, moreLoaded: true };
  const not = { canPlay: false, moreLoaded: true };
  it('says so once, keeps a hiccup to itself, and tells of a stall again and again [Q-345, Q-346, Q-349]', () => {
    const r = createReadiness();
    expect(r.step(1, not, 0)).toEqual({ cue: 1, ready: false, why: 'load' });
    expect(r.step(1, ok, 100)).toEqual({ cue: 1, ready: true });
    expect(r.step(1, ok, 200)).toBeNull();
    expect(r.step(1, not, 300)).toBeNull();
    expect(r.step(1, ok, 1_200)).toBeNull();
    expect(r.step(1, not, 2_000)).toBeNull();
    expect(r.step(1, not, 3_000)).toEqual({ cue: 1, ready: false, why: 'load' });
    expect(r.step(1, not, 5_000)).toBeNull();
    expect(r.step(1, not, 8_000)).toEqual({ cue: 1, ready: false, why: 'load' });
    expect(r.step(2, ok, 8_100)).toEqual({ cue: 2, ready: true });
  });
  it('with nothing loaded it says so at once, and after its own jump it takes longer [Q-347, Q-348]', () => {
    const r = createReadiness();
    r.step(1, ok, 0);
    expect(r.step(1, { canPlay: false, moreLoaded: false }, 10)).toMatchObject({ ready: false });
    r.step(1, ok, 20);
    r.ownJump(30);
    r.step(1, not, 40);
    expect(r.step(1, not, 2_000)).toBeNull();
    expect(r.step(1, not, 4_100)).toMatchObject({ ready: false });
  });
});

describe('catching up by speed', () => {
  /** How long it takes until it's in step, in ms, and the fastest it went. */
  function catchUp(off: number, startsLate: boolean) {
    const follower = createFollower();
    const player = { time: 100, paused: true, seeking: false, ready: true, ended: false, length: 600, rate: 1 };
    let pos = 100;
    let fastest = 1;
    const step = (now: number) => {
      const room = { pos, running: true, startsIn: 0, rate: 1, cue: 1 };
      for (const order of follower.step(room, player, now)) {
        if (order.do === 'rate') player.rate = order.rate;
        if (order.do === 'play') player.paused = false;
      }
      fastest = Math.max(fastest, player.rate);
    };
    step(0);
    if (!startsLate) for (let now = 250; now <= 20_000; now += 250) step(now);
    player.time -= off;
    for (let ms = 250; ms < 30_000; ms += 250) {
      pos += 0.25;
      player.time += 0.25 * player.rate;
      step((startsLate ? 0 : 20_000) + ms);
      if (pos - player.time < 0.045) return { ms, fastest };
    }
    return { ms: Number.POSITIVE_INFINITY, fastest };
  }

  it('one that started late is in step within a few seconds', () => {
    const late = catchUp(0.3, true);
    expect(late.ms).toBeLessThan(5_000);
    expect(late.fastest).toBeLessThanOrEqual(1.1);
  });
  it('in the middle of a film it goes gently', () => {
    const later = catchUp(0.3, false);
    expect(later.fastest).toBeLessThanOrEqual(1.05);
    expect(later.ms).toBeLessThan(12_000);
  });
});

it('a player that goes along already isn’t sent anywhere first, only when the room jumps', () => {
  const room = { pos: 100, running: true, startsIn: -5_000, rate: 1, cue: 7 };
  const player = { time: 99.9, paused: false, seeking: false, ready: true, ended: false, length: 600, rate: 1 };
  const does = (f: ReturnType<typeof createFollower>, r = room) => f.step(r, player, 0).map((order) => order.do);
  expect(does(createFollower())).toEqual(['seek']);
  const along = createFollower(undefined, 7);
  expect(does(along)).toEqual(['rate']);
  expect(does(along, { ...room, pos: 300, cue: 8 })).toEqual(['seek']);
});

describe('YouTube, which only takes its own speeds', () => {
  it('two that stand still never show places further apart than two that move [Q-350]', () => {
    // One a little behind the room, one a little ahead, each as far off as it may stay.
    const rest = (off: number) => {
      const player = { time: 100 + off, paused: true, seeking: false, ready: true, ended: false, length: 200, rate: 1 };
      const room = { pos: 100, running: false, startsIn: 0, rate: 1, cue: 1 };
      const follower = createFollower();
      for (let now = 0; now < 5_000; now += 250)
        for (const order of follower.step(room, player, now)) if (order.do === 'seek') player.time = order.to;
      return player.time;
    };
    const places = [-0.12, -0.055, -0.04, 0, 0.04, 0.055, 0.12].map(rest);
    expect(Math.max(...places) - Math.min(...places)).toBeLessThan(0.1);
  });
  it('jumps when it’s far off, and learns how far ahead to aim', () => {
    const f = createFollower(YOUTUBE);
    let at = 0;
    const later = (ms: number) => {
      at += ms;
      return at;
    };
    const player = (time: number) => ({
      time,
      paused: false,
      seeking: false,
      ready: true,
      ended: false,
      length: 600,
      rate: 1,
    });
    const room = (pos: number) => ({ pos, running: true, startsIn: -1, rate: 1, cue: 1 });
    f.step(room(10), player(10), at);
    const first = f.step(room(20), player(12), later(5_000));
    expect(first).toEqual([{ do: 'seek', to: 20.15 }]);
    f.step(room(21), player(20.4), later(1_000)); // landed 0.6 s behind
    expect(f.lead()).toBeCloseTo(0.45);
  });
  it('doesn’t start the loading over while a film that was opened late is still coming', () => {
    const f = createFollower();
    const did: string[] = [];
    const player = { time: 100, paused: false, seeking: true, ready: false, ended: false, length: 600, rate: 1 };
    for (let now = 0; now <= 4_000; now += 250) {
      // Its first picture after 3.5 seconds, with enough film for where the room is by then.
      const ready = now >= 3_500;
      const room = { pos: 100 + now / 1000, running: true, startsIn: -1, rate: 1, cue: 7 };
      const orders = f.step(room, { ...player, ready, seeking: !ready, loadedAt: () => ready }, now);
      did.push(...orders.map((o) => (o.do === 'seek' ? `${now}: to ${o.to}` : o.do)));
    }
    expect(did).toEqual(['3500: to 103.65']);
  });
  it('catches up by its own next speed, and only once it’s surely behind', () => {
    const f = createFollower(YOUTUBE);
    let at = 0;
    const later = (ms: number) => {
      at += ms;
      return at;
    };
    const player = (off: number, rate = 1) => ({
      time: 50 + at / 1000 + off,
      paused: false,
      seeking: false,
      ready: true,
      ended: false,
      length: 600,
      rate,
    });
    const room = () => ({ pos: 50 + at / 1000, running: true, startsIn: -1, rate: 1, cue: 1 });
    f.step(room(), player(0), at);
    at += 2_000;
    for (const off of [-0.02, -0.4, 0.01, -0.05, 0]) {
      expect(f.step(room(), player(off), at)).toEqual([]);
      at += 250;
    }
    const said: Order[] = [];
    for (let i = 0; i < 5; i++) {
      said.push(...f.step(room(), player(-0.4), at));
      at += 250;
    }
    expect(said).toEqual([{ do: 'rate', rate: 1.25 }]);
    expect(f.step(room(), player(-0.2, 1.25), at)).toEqual([]);
    expect(f.step(room(), player(-0.03, 1.25), later(250))).toEqual([{ do: 'rate', rate: 1 }]);
  });
});
