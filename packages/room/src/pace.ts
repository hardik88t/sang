const CHECK_BUSY_MS = 10_000;
const CHECK_IDLE_MS = 5 * 60_000;
const BUSY_MS = 60_000;

/**
 * How often the room looks whether its connections still live: often while things happen,
 * rarely in a quiet room, which then sleeps and costs nothing. Kept in storage, because a
 * room that sleeps in between would otherwise start again each time.
 */
export class Pace {
  #next: number;
  #busyUntil: number;
  #changed = false;

  constructor(saved: { next: number; busyUntil: number } | undefined) {
    this.#next = saved?.next ?? 0;
    this.#busyUntil = saved?.busyUntil ?? 0;
  }

  /** Something happened. Written down only now and then: a message shouldn't cost a write. */
  busy(now: number) {
    if (this.#busyUntil - now > BUSY_MS / 2) return;
    this.#busyUntil = now + BUSY_MS;
    this.#set(Math.min(this.#next, now + CHECK_BUSY_MS));
  }

  isDue = (now: number) => now >= this.#next;

  looked(now: number) {
    this.#set(now + (now < this.#busyUntil ? CHECK_BUSY_MS : CHECK_IDLE_MS));
  }

  /** The next time to look, always ahead. */
  next(now: number): number {
    if (this.#next <= now) this.#set(now + CHECK_BUSY_MS);
    return this.#next;
  }

  #set(next: number) {
    this.#next = next;
    this.#changed = true;
  }

  /** What to store, if it changed since the last time. */
  takeChange(): { next: number; busyUntil: number } | null {
    if (!this.#changed) return null;
    this.#changed = false;
    return { next: this.#next, busyUntil: this.#busyUntil };
  }
}
