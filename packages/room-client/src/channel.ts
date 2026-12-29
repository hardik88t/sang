import { backoff, realTimers, type Timers } from '@sang/kit';
import { CLOSE, PING, PONG, SILENT_MS } from '@sang/protocol';
import type { Connect, Connection } from './transport.ts';

const PING_EVERY_MS = 25_000;

/** What it says by itself. `again`: after a break, ask for the current state once more. `signedOut`: that was the last. */
export type ChannelNews = { t: 'again' } | { t: 'signedOut' };

/**
 * A connection that only listens: it opens when someone listens, comes back by itself, and closes
 * when nobody does. After a break `again` listeners hear of it, for what they may have missed.
 */
export class EventChannel<E extends { t: string }> {
  readonly #connect: Connect;
  readonly #timers: Timers;
  readonly #random: () => number;
  readonly #listeners = new Set<(event: E | ChannelNews) => void>();
  #connection: Connection | null = null;
  #stopTimer: (() => void) | null = null;
  #heardAt = 0;
  #tries = 0;
  #wasOpen = false;

  constructor(options: { connect: Connect; timers?: Timers; random?: () => number }) {
    this.#connect = options.connect;
    this.#timers = options.timers ?? realTimers;
    this.#random = options.random ?? Math.random;
  }

  listen(listener: (event: E | ChannelNews) => void): () => void {
    this.#listeners.add(listener);
    if (!this.#connection && !this.#stopTimer) this.#open();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) this.stop();
    };
  }

  /** The network may be back: don't wait for the next try. */
  poke() {
    if (this.#listeners.size === 0) return;
    if (!this.#connection) this.#open();
    else this.#connection.send(PING);
  }

  stop() {
    this.#stopTimer?.();
    this.#stopTimer = null;
    const open = this.#connection;
    this.#connection = null;
    this.#wasOpen = false;
    open?.close(CLOSE.left);
  }

  #after(ms: number, run: () => void) {
    this.#stopTimer?.();
    this.#stopTimer = this.#timers.after(ms, run);
  }

  #open() {
    let mine: Connection | null = null;
    const isMine = () => mine !== null && this.#connection === mine;
    mine = this.#connect({
      opened: () => {
        if (!isMine()) return;
        this.#tries = 0;
        if (this.#wasOpen) this.#tell({ t: 'again' });
        this.#wasOpen = true;
        this.#beat();
      },
      heard: (frame) => {
        if (!isMine()) return;
        this.#heardAt = this.#timers.now();
        if (frame !== PONG) this.#tell(JSON.parse(frame) as E);
      },
      closed: (code) => {
        if (!isMine()) return;
        this.#connection = null;
        if (code !== CLOSE.signedOut) return this.#later();
        this.stop();
        this.#tell({ t: 'signedOut' });
      },
    });
    this.#connection = mine;
    this.#heardAt = this.#timers.now();
    this.#after(SILENT_MS, () => this.#giveUp());
  }

  #beat() {
    if (this.#timers.now() - this.#heardAt > PING_EVERY_MS + SILENT_MS) return this.#giveUp();
    this.#connection?.send(PING);
    this.#after(PING_EVERY_MS, () => this.#beat());
  }

  #giveUp() {
    const dead = this.#connection;
    this.#connection = null;
    dead?.close(CLOSE.silent);
    this.#later();
  }

  #later() {
    this.#after(backoff(this.#tries++, { first: 1_000, most: 60_000, random: this.#random }), () => this.#open());
  }

  #tell(event: E | ChannelNews) {
    for (const listener of [...this.#listeners]) listener(event);
  }
}
