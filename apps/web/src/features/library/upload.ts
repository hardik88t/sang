import { backoff, type Timers } from '@sang/kit';
import { ApiError } from '@/app/api.ts';

// A file on its way to Sang, in pieces: one that's lost on the way is sent again, and not the rest.

/** What it's sent with. */
export interface Wire {
  add(name: string, size: number, signal: AbortSignal): Promise<{ id: string; piece: number }>;
  piece(id: string, n: number, body: Blob, signal: AbortSignal): Promise<unknown>;
  done(id: string, signal: AbortSignal): Promise<unknown>;
  remove(id: string): Promise<unknown>;
}

/** Pieces under way at once. One alone would leave the line empty while a far server answers. */
const AT_ONCE = 3;
const TRIES = 5;
/** These may go better a little later. */
const PASSES = ['offline', 'broken', 'slow_down', 'unreachable'];
export const passes = (error: unknown): boolean => error instanceof ApiError && PASSES.includes(error.code);

export class Upload {
  readonly #file: File;
  readonly #wire: Wire;
  readonly #timers: Timers;
  #at: { id: string; piece: number; count: number; left: number[] } | null = null;

  constructor(file: File, wire: Wire, timers: Timers) {
    this.#file = file;
    this.#wire = wire;
    this.#timers = timers;
  }

  /** Sends what isn't there yet. After a failure it goes on from where it was. `told`: how far it is, from 0 to 1. */
  async go(signal: AbortSignal, told: (part: number) => void): Promise<void> {
    const { size, name } = this.#file;
    if (!this.#at) {
      const { id, piece } = await this.#wire.add(name, size, signal);
      const count = Math.ceil(size / piece);
      this.#at = { id, piece, count, left: Array.from({ length: count }, (_, n) => n) };
    }
    const { id, count, left } = this.#at;
    let there = count - left.length;
    // When one piece can't be sent, the others stop too: later all of them go on together.
    const stopped = new AbortController();
    const stop = () => stopped.abort(signal.reason);
    signal.addEventListener('abort', stop);
    const lane = async (most = count) => {
      for (let sent = 0; sent < most && left.length && !stopped.signal.aborted; sent++) {
        const n = left.shift() as number;
        try {
          await this.#send(n, stopped.signal);
        } catch (error) {
          left.unshift(n);
          stopped.abort(error);
          return;
        }
        told(++there / count);
      }
    };
    try {
      // The first goes alone: by that one Sang sees whether it's sound at all.
      if (left[0] === 0) await lane(1);
      await Promise.all(Array.from({ length: AT_ONCE }, () => lane()));
      stopped.signal.throwIfAborted();
      await this.#wire.done(id, signal);
    } catch (error) {
      // It took so long that Sang let go of it, so the next try starts over.
      if (error instanceof ApiError && error.code === 'gone') this.#at = null;
      throw error;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  async #send(n: number, signal: AbortSignal) {
    const at = this.#at;
    if (!at) return;
    const body = this.#file.slice(n * at.piece, (n + 1) * at.piece);
    for (let tries = 1; ; tries++) {
      try {
        await this.#wire.piece(at.id, n, body, signal);
        return;
      } catch (error) {
        if (signal.aborted || !passes(error) || tries >= TRIES) throw error;
        const wait = (error as ApiError).wait;
        await this.#pause(wait ? wait * 1000 : backoff(tries, { first: 1000 }), signal);
      }
    }
  }

  #pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const stop = this.#timers.after(ms, resolve);
      signal.addEventListener('abort', () => {
        stop();
        reject(signal.reason);
      });
    });

  /** What's there of it goes. */
  async forget(): Promise<void> {
    const at = this.#at;
    this.#at = null;
    if (at) await this.#wire.remove(at.id).catch(() => {});
  }
}
