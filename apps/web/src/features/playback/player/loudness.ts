import { createStore } from '@sang/kit';
import { createFields } from './fields.ts';
import type { Keep } from './state.ts';

/** How loud the film is on this device, and what makes it quieter for a while. */
export function createLoudness(keep: Keep, apply: (volume: number, muted: boolean) => void) {
  const kept = Number(keep.get('volume') ?? 1);
  const state = createFields({ level: kept >= 0 && kept <= 1 ? kept : 1, muted: keep.get('muted') === '1' });
  /** Quieter while someone talks: 1 is as loud as it's set. */
  const duck = createStore(1);
  /** Silent until told otherwise, without it being a choice to remember: headphones were pulled out. */
  let hushed = false;
  const again = () => {
    const { level, muted } = state.get();
    apply(level * Math.max(0, Math.min(1, duck.get())), muted || hushed);
  };
  duck.subscribe(again);
  const setMuted = (muted: boolean) => {
    hushed = false;
    state.set({ muted });
    keep.set('muted', muted ? '1' : null);
    again();
  };
  return {
    state,
    duck,
    again,
    setMuted,
    /** Down to nothing is muted, and unmuting brings back what could last be heard. */
    setLevel(level: number) {
      const clean = Math.max(0, Math.min(1, level));
      if (clean === 0) return setMuted(true);
      state.set({ level: clean });
      keep.set('volume', String(clean));
      setMuted(false);
    },
    hush(on: boolean) {
      hushed = on;
      again();
    },
  };
}
