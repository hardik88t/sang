// The room's clock, read from this device. Every answer to a `pb.time` message says
// what the room's clock showed; half the round trip is how far off that can be,
// so the quickest answer is the one to trust, until it has grown old.
import type { Ms } from '../timeline.ts';

/** Two clocks part by at most about this much (50 parts in a million). */
const DRIFT = 50e-6;
/** The best ones, not the newest: while a film fills the line every answer is late, for as long as that takes. */
const KEEP = 12;
/** Before the first answer: a message from the room says at least that its clock got this far. */
const GUESS_MS = 1_000;

interface Sample {
  offset: number;
  error: number;
  at: Ms;
}

export interface RoomClock {
  /** The room's time now. */
  now(): Ms;
  /** An answer to a `pb.time` message: `a` as this device sent it, `b` the room's clock. */
  answered(a: Ms, b: Ms): void;
  /** A message the room stamped, for a first guess. */
  heard(b: Ms): void;
  /** Start over: this device slept, or its clock was changed. */
  reset(): void;
  /** How far off now() may be, in ms. Infinity until the room was heard. */
  error(): number;
  /** The round trip of the best answer, in ms. */
  rtt(): number | null;
}

export function createRoomClock(local: () => Ms): RoomClock {
  let samples: Sample[] = [];
  let guess: Sample | null = null;

  const errorOf = (s: Sample, now: Ms) => s.error + Math.max(0, now - s.at) * DRIFT;
  const best = (now: Ms): Sample | null =>
    samples.reduce<Sample | null>((a, b) => (a && errorOf(a, now) <= errorOf(b, now) ? a : b), null) ?? guess;

  return {
    now() {
      const t = local();
      return t + (best(t)?.offset ?? 0);
    },
    answered(a, b) {
      const now = local();
      const rtt = now - a;
      if (!(rtt >= 0) || !Number.isFinite(b)) return; // asked before a reset, or nonsense
      samples = [...samples, { offset: b - (a + rtt / 2), error: rtt / 2, at: now }]
        .sort((x, y) => errorOf(x, now) - errorOf(y, now))
        .slice(0, KEEP);
    },
    heard(b) {
      if (samples.length || !Number.isFinite(b)) return;
      const at = local();
      const offset = b - at;
      // A message can only be late, so the furthest-ahead guess is the nearest.
      if (!guess || offset > guess.offset) guess = { offset, error: GUESS_MS, at };
    },
    reset() {
      samples = [];
      guess = null;
    },
    error() {
      const now = local();
      const s = best(now);
      return s ? errorOf(s, now) : Number.POSITIVE_INFINITY;
    },
    rtt() {
      const s = best(local());
      return s && s !== guess ? s.error * 2 : null;
    },
  };
}
