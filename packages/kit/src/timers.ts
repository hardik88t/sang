/** Time as something that can be handed in, so tests don't wait for it. */
export interface Timers {
  now(): number;
  /** Runs `run` once after `ms`. Returns the way to call it off. */
  after(ms: number, run: () => void): () => void;
}

type Clock = { setTimeout(run: () => void, ms: number): unknown; clearTimeout(id: unknown): void };

export const realTimers: Timers = {
  now: () => Date.now(),
  after(ms, run) {
    const clock = globalThis as unknown as Clock;
    const id = clock.setTimeout(run, ms);
    return () => clock.clearTimeout(id);
  },
};

/** Time that moves only when told to. */
export class FakeTimers implements Timers {
  #now: number;
  #next = 1;
  #jobs = new Map<number, { at: number; run: () => void }>();

  constructor(now = 1_000_000) {
    this.#now = now;
  }

  now = () => this.#now;

  after = (ms: number, run: () => void) => {
    const id = this.#next++;
    this.#jobs.set(id, { at: this.#now + Math.max(0, ms), run });
    return () => {
      this.#jobs.delete(id);
    };
  };

  /** Moves time on, running what falls due on the way, in order. */
  advance(ms: number) {
    const end = this.#now + ms;
    for (;;) {
      const due = [...this.#jobs].filter(([, j]) => j.at <= end).sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
      if (!due) break;
      const [id, job] = due;
      this.#jobs.delete(id);
      this.#now = Math.max(this.#now, job.at);
      job.run();
    }
    this.#now = end;
  }
}
