// A mic or a camera of this device: open while it's wanted, closed otherwise, whatever
// is pressed in the meantime. One that is taken away is opened again once.

import type { Said } from '@sang/words';

export interface Opened {
  /** What is sent. */
  track: MediaStreamTrack;
  /** What the browser gave, which says when it's taken away. */
  raw: MediaStreamTrack;
  /** What it was opened with: another answer from `setup` opens it again. */
  setup: string;
  close: () => void;
}

export interface DeviceOptions {
  setup: () => Promise<string>;
  open: () => Promise<Omit<Opened, 'setup'>>;
  onChange: () => void;
}

/** What to tell the person when it can't be had. */
export class DeviceError extends Error {
  declare message: Said;
  constructor(text: Said) {
    super(text);
  }
}

const AGAIN_MS = 400; // the system may need a moment to let go of it
const TWICE_MS = 10_000; // taken away again this soon: it stays off
const HELD_MS = 1_000; // a shorter silence from the system isn't worth telling

export class Device {
  readonly #opts: DeviceOptions;
  #want = false;
  #opened: Opened | null = null;
  #check = false;
  #busy = false;
  #running: Promise<void> = Promise.resolve();
  #lostAt = -Infinity;
  #heldTimer: ReturnType<typeof setTimeout> | undefined;
  #held = false;
  /** Why it isn't on, in words for the person. */
  error: Said | '' = '';

  constructor(opts: DeviceOptions) {
    this.#opts = opts;
  }

  get track(): MediaStreamTrack | null {
    return this.#opened?.track ?? null;
  }
  /** The browser's own track, to ask it for something else while it's open. */
  get raw(): MediaStreamTrack | null {
    return this.#opened?.raw ?? null;
  }
  get opening(): boolean {
    return this.#want && !this.#opened;
  }
  /** Open, and not taken by the system for something else, such as a phone call. */
  get live(): boolean {
    return Boolean(this.#opened) && !this.#held;
  }

  /** On or off. Answers whether it is on once that's settled. */
  async set(on: boolean): Promise<boolean> {
    this.#want = on;
    this.error = '';
    await this.#settle();
    return Boolean(this.#opened);
  }

  /** A setting changed: one that's open opens again if it should be opened differently. */
  async refresh(): Promise<void> {
    if (!this.#want) return;
    this.#check = true;
    await this.#settle();
  }

  #settle(): Promise<void> {
    if (!this.#busy) this.#running = this.#run();
    return this.#running;
  }

  // Goes on until the device is as it's wanted, also when that changes on the way.
  async #run(): Promise<void> {
    this.#busy = true;
    try {
      while (this.#want ? !this.#opened || this.#check : this.#opened) {
        if (!this.#want) {
          this.#close();
          continue;
        }
        this.#check = false;
        const setup = await this.#opts.setup();
        if (this.#opened?.setup === setup) continue;
        this.#close(); // the old one first: some phones can't have two open
        this.#opts.onChange();
        try {
          this.#keep({ ...(await this.#opts.open()), setup });
        } catch (err) {
          this.error = err instanceof DeviceError ? err.message : 'That didn’t work';
          this.#want = false;
        }
      }
    } finally {
      this.#busy = false;
    }
    this.#opts.onChange();
  }

  #keep(opened: Opened): void {
    this.#opened = opened;
    this.#held = opened.raw.muted;
    opened.raw.onended = () => {
      void this.#lost(opened);
    };
    opened.raw.onmute = () => {
      clearTimeout(this.#heldTimer);
      this.#heldTimer = setTimeout(() => this.#hold(opened, true), HELD_MS);
    };
    opened.raw.onunmute = () => {
      clearTimeout(this.#heldTimer);
      this.#hold(opened, false);
    };
  }

  #hold(opened: Opened, held: boolean): void {
    if (this.#opened !== opened || this.#held === held) return;
    this.#held = held;
    this.#opts.onChange();
  }

  async #lost(opened: Opened): Promise<void> {
    if (this.#opened !== opened) return;
    this.#close();
    const again = performance.now() - this.#lostAt > TWICE_MS;
    this.#lostAt = performance.now();
    if (again)
      await new Promise((r) => {
        setTimeout(r, AGAIN_MS);
      });
    else this.#want = false;
    await this.#settle();
    // `settle` had nothing to do.
    this.#opts.onChange();
  }

  #close(): void {
    const opened = this.#opened;
    if (!opened) return;
    this.#opened = null;
    this.#held = false;
    clearTimeout(this.#heldTimer);
    opened.raw.onended = null;
    opened.raw.onmute = null;
    opened.raw.onunmute = null;
    opened.close();
    opened.raw.stop();
    opened.track.stop();
  }
}
