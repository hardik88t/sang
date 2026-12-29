// When this device says it's ready, or isn't. The room waits for a real stall,
// never for a hiccup: a busy phone stops for a moment now and then with plenty
// loaded, and stopping everyone for that makes the next hiccup.
import type { NotReady } from '@sang/protocol';
import type { Ms } from '../timeline.ts';

/** With film loaded, a player gets this long to recover before the room hears of it. */
export const HICCUP_MS = 1_000;
/** After its own small jump to get in step it gets longer. */
export const OWN_JUMP_MS = 4_000;
/** Not ready is said again this often, or the room stops waiting. */
export const AGAIN_MS = 5_000;

export interface PlayerState {
  /** It can play from where the room is, now. */
  canPlay: boolean;
  /** There's film loaded past this moment. */
  moreLoaded: boolean;
  /** Something else than loading keeps it from playing. */
  why?: NotReady;
  pct?: number;
}

export type Report = { cue: number; ready: true } | { cue: number; ready: false; why: NotReady; pct?: number };

export function createReadiness() {
  let cue: number | null = null;
  let told: Report | null = null;
  let toldAt: Ms = 0;
  let stoppedAt: Ms | null = null;
  let ownJumpAt: Ms = Number.NEGATIVE_INFINITY;

  return {
    /** This device moved its player a little by itself, to match the room. */
    ownJump(now: Ms) {
      ownJumpAt = now;
    },
    /** The connection is new: the room has to be told again. */
    again() {
      told = null;
    },

    /** Look at the player: what to tell the room, or null when it knows. */
    step(at: number, s: PlayerState, now: Ms): Report | null {
      if (at !== cue) {
        cue = at;
        told = null;
        stoppedAt = null;
      }
      if (s.canPlay && !s.why) {
        stoppedAt = null;
        if (told?.ready) return null;
        told = { cue, ready: true };
        return told;
      }
      stoppedAt ??= now;
      const why = s.why ?? 'load';
      const patience =
        !told?.ready || s.why || !s.moreLoaded ? 0 : now - ownJumpAt < OWN_JUMP_MS ? OWN_JUMP_MS : HICCUP_MS;
      if (now - stoppedAt < patience) return null;
      const known = told && !told.ready && told.why === why && told.pct === s.pct;
      if (known && (why === 'no' || now - toldAt < AGAIN_MS)) return null;
      toldAt = now;
      told = { cue, ready: false, why, ...(s.pct === undefined ? {} : { pct: s.pct }) };
      return told;
    },
  };
}
export type Readiness = ReturnType<typeof createReadiness>;
