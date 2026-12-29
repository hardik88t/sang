import { realTimers, type Timers } from '@sang/kit';

/** A device too busy to show the film gets fewer pictures a second in the call, both ways. Same size and shape. */
const STEPS = [null, 6, 3] as const;
const CALM_MS = 30_000;
const CALM_MOST_MS = 8 * 60_000;

/**
 * One step down each time the film stutters, and one back up after a calm half minute. If that
 * was too early the next wait is twice as long, so a slow phone doesn't go up and down all evening.
 */
export class Easing {
  readonly #changed: (fps: number | null) => void;
  readonly #timers: Timers;
  #step = 0;
  #calm = CALM_MS;
  #roseAt = Number.NEGATIVE_INFINITY;
  #stop: (() => void) | null = null;

  constructor(changed: (fps: number | null) => void, timers: Timers = realTimers) {
    this.#changed = changed;
    this.#timers = timers;
  }

  /** Pictures a second; null is all of them. */
  get fps(): number | null {
    return STEPS[this.#step] ?? null;
  }

  strained() {
    if (this.#timers.now() - this.#roseAt < CALM_MS) this.#calm = Math.min(CALM_MOST_MS, this.#calm * 2);
    this.#roseAt = Number.NEGATIVE_INFINITY;
    this.#to(Math.min(STEPS.length - 1, this.#step + 1));
  }

  /** The call ended. */
  reset() {
    this.#calm = CALM_MS;
    this.#roseAt = Number.NEGATIVE_INFINITY;
    this.#to(0);
  }

  #to(step: number) {
    this.#stop?.();
    this.#stop = step === 0 ? null : this.#timers.after(this.#calm, () => this.#rise());
    if (step === this.#step) return;
    this.#step = step;
    this.#changed(this.fps);
  }

  #rise() {
    this.#roseAt = this.#timers.now();
    this.#to(this.#step - 1);
  }
}
