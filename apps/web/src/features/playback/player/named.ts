import { realTimers, type Timers } from '@sang/kit';

/** Timers with names: starting one stops the one before it. */
export function namedTimers<N extends string>(timers: Timers = realTimers) {
  const running = new Map<N, () => void>();
  const stop = (name: N) => {
    running.get(name)?.();
    running.delete(name);
  };
  return {
    start(name: N, ms: number, run: () => void) {
      stop(name);
      running.set(
        name,
        timers.after(ms, () => {
          running.delete(name);
          run();
        }),
      );
    },
    stop,
    stopAll() {
      for (const name of [...running.keys()]) stop(name);
    },
    runs: (name: N) => running.has(name),
  };
}
