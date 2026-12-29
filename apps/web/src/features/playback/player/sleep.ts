// The sleep timer: it pauses the film for everyone, after some minutes or at the
// film's end.
import type { Ms, Secs } from '@sang/sync';
import { createFields } from './fields.ts';

export type SleepChoice = number | 'end' | null;
export const SLEEP_MINUTES = [15, 30, 60] as const;
/** This close to the end counts as the end: after it the next film would start. */
const END_S = 0.6;

export function createSleep(pause: () => void, local: () => Ms) {
  const state = createFields<{ choice: SleepChoice; until: Ms | null }>({ choice: null, until: null });
  const off = () => state.set({ choice: null, until: null });
  return {
    state,
    set(choice: SleepChoice) {
      state.set({ choice, until: typeof choice === 'number' ? local() + choice * 60_000 : null });
    },
    /** Whole minutes to go. */
    left: (): number | null => {
      const { until } = state.get();
      return until === null ? null : Math.max(0, Math.ceil((until - local()) / 60_000));
    },
    look(at: { running: boolean; pos: Secs; length: Secs | null }) {
      const { choice, until } = state.get();
      const due =
        choice === 'end' ? at.length !== null && at.length - at.pos < END_S : until !== null && local() >= until;
      if (!due) return;
      off();
      if (at.running) pause();
    },
  };
}
export type Sleep = ReturnType<typeof createSleep>;
