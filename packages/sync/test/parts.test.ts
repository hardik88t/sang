import { describe, expect, it } from 'vitest';
import { createFollower, createReadiness, createRoomClock, readToRoom, YOUTUBE } from '../src';

describe('the room’s clock', () => {
  it('trusts the quickest answer, and a newer one once that has grown old', () => {
    let t = 0;
    const clock = createRoomClock(() => t);
    const answer = (at: number, rtt: number, room: number) => { t = at + rtt; clock.answered(at, room); };
    expect(clock.error()).toBe(Infinity);
    answer(0, 40, 1_020);
    expect(clock.now() - t).toBe(1_000);
    answer(1_000, 900, 2_800);                 // slow, and uneven
    expect(clock.now() - t).toBe(1_000);
    answer(2_000_000, 60, 2_001_130);          // half an hour later: clocks drift
    expect(clock.now() - t).toBe(1_100);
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
  it('takes only what makes sense', () => {
    for (const bad of [
      null, 'x', [], {}, { t: 'pb.cmd' }, { t: 'pb.cmd', id: 1, turn: 0, cmd: { do: 'seek', to: NaN } }, { t: 'pb.cmd', id: 1, turn: 0, cmd: { do: 'seek', to: -4 } },
      { t: 'pb.cmd', id: 1, turn: 0, cmd: { do: 'rate', rate: 40 } }, { t: 'pb.cmd', id: 1.5, turn: 0, cmd: { do: 'play' } }, { t: 'pb.ready', cue: '1', ready: true },
      { t: 'pb.length', turn: 1, secs: Infinity }, { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'p2p:someone' } } }, { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'remove', item: {} } },
      { t: 'time', a: 'now' }, { t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'add', items: [] } },
    ]) expect(readToRoom(bad)).toBeNull();
    expect(readToRoom({ t: 'pb.ready', cue: 3, ready: false, why: '<b>', pct: 250 })).toEqual({ t: 'pb.ready', cue: 3, ready: false, why: 'load', pct: 100 });
    expect(readToRoom({ t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: ' yt:x ', title: ' a\n b ', evil: 1 } } }))
      .toEqual({ t: 'q.cmd', id: 1, turn: 0, cmd: { do: 'put', item: { key: 'yt:x', title: 'a b' }, pos: 0, play: true } });
  });
});

describe('saying when it’s ready', () => {
  const ok = { canPlay: true, moreLoaded: true };
  const not = { canPlay: false, moreLoaded: true };
  it('says so once, keeps a hiccup to itself, and tells of a stall again and again', () => {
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
  it('with nothing loaded it says so at once, and after its own jump it takes longer', () => {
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

describe('YouTube, which only takes its own speeds', () => {
  it('jumps when it’s far off, and learns how far ahead to aim', () => {
    const f = createFollower(YOUTUBE);
    let at = 0;
    const player = (time: number) => ({ time, paused: false, seeking: false, ready: true, ended: false, length: 600, rate: 1 });
    const room = (pos: number) => ({ pos, running: true, startsIn: -1, rate: 1, cue: 1 });
    f.step(room(10), player(10), at);
    const first = f.step(room(20), player(12), at += 5_000);
    expect(first).toEqual([{ do: 'seek', to: 20.15 }]);
    f.step(room(21), player(20.4), at += 1_000);        // landed 0.6 s behind
    expect(f.lead()).toBeCloseTo(0.45);
  });
  it('catches up by its own next speed, and only once it’s surely behind', () => {
    const f = createFollower(YOUTUBE);
    let at = 0;
    const player = (off: number, rate = 1) => ({ time: 50 + at / 1000 + off, paused: false, seeking: false, ready: true, ended: false, length: 600, rate });
    const room = () => ({ pos: 50 + at / 1000, running: true, startsIn: -1, rate: 1, cue: 1 });
    f.step(room(), player(0), at);
    at += 2_000;
    for (const off of [-0.02, -0.4, 0.01, -0.05, 0]) { expect(f.step(room(), player(off), at)).toEqual([]); at += 250; }
    const said = [];
    for (let i = 0; i < 5; i++) { said.push(...f.step(room(), player(-0.4), at)); at += 250; }
    expect(said).toEqual([{ do: 'rate', rate: 1.25 }]);
    expect(f.step(room(), player(-0.2, 1.25), at)).toEqual([]);
    expect(f.step(room(), player(-0.03, 1.25), at += 250)).toEqual([{ do: 'rate', rate: 1 }]);
  });
});
