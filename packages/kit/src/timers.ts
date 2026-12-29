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

/**
 * Time as this page lives it: while the computer sleeps or the page is frozen, it stands still. For whoever looks at
 * least every few seconds. A longer gap than `most` is one in which nothing here ran.
 */
export function livingTimers(timers: Timers = realTimers, most = 10_000): Timers {
  let seen = timers.now();
  let slept = 0;
  return {
    now() {
      const now = timers.now();
      if (now - seen > most) slept += now - seen;
      seen = now;
      return now - slept;
    },
    after: timers.after,
  };
}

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

  /** The computer sleeps: time goes by, and what falls due meanwhile runs late. */
  sleep(ms: number) {
    this.#now += ms;
  }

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
