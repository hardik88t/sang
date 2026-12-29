import { Trouble } from './failure.ts';

const MB = 1024 * 1024;

type AnyReader = {
  read(view?: Uint8Array): Promise<{ value?: Uint8Array; done: boolean }>;
  /** Cloudflare's: waits for that many bytes, so a big film takes far fewer calls. */
  readAtLeast?(least: number, view: Uint8Array): Promise<{ value?: Uint8Array; done: boolean }>;
  cancel(why?: unknown): Promise<void>;
};

/**
 * Reads a body in pieces of a chosen size. A connection that goes silent is
 * dropped after `stallMs`: reading then throws Trouble.
 */
export class Taker {
  /** Nothing more is coming. */
  over = false;
  private readonly reader: AnyReader;
  private readonly byob: boolean;
  private left: Uint8Array | null = null;
  private stopped = false;

  private readonly stallMs: number;

  constructor(body: ReadableStream<Uint8Array>, stallMs = 20_000) {
    this.stallMs = stallMs;

    let reader: unknown;
    let byob = false;
    try {
      reader = body.getReader({ mode: 'byob' });
      byob = true;
    } catch {
      reader = body.getReader();
    }
    this.reader = reader as AnyReader;
    this.byob = byob;
  }

  private async read(ask: () => Promise<{ value?: Uint8Array; done: boolean }>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silent = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Trouble('link', 'The connection went silent')), this.stallMs);
    });
    try {
      return await Promise.race([ask(), silent]);
    } catch (err) {
      this.stop();
      throw err instanceof Trouble
        ? err
        : new Trouble('link', `The connection dropped (${err instanceof Error ? err.message : err})`);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /**
   * Up to `size` bytes, fewer only at the end. `watch` is told how many have
   * come so far, and may throw to give up.
   */
  async take(size: number, watch?: (got: number) => void): Promise<Uint8Array<ArrayBuffer>> {
    let buffer = new ArrayBuffer(size);
    let got = 0;
    if (this.left) {
      got = Math.min(size, this.left.length);
      new Uint8Array(buffer).set(this.left.subarray(0, got));
      this.left = got < this.left.length ? this.left.subarray(got) : null;
    }
    while (got < size && !this.over) {
      if (this.stopped) throw new Trouble('link', 'Stopped reading');
      if (this.byob) {
        const view = new Uint8Array(buffer, got, size - got);
        const { reader } = this;
        const { value, done } = await this.read(() =>
          reader.readAtLeast ? reader.readAtLeast(Math.min(MB / 2, size - got), view) : reader.read(view),
        );
        if (value) {
          buffer = value.buffer as ArrayBuffer; // it's handed over and back
          got += value.byteLength;
        }
        if (done) this.over = true;
      } else {
        const { value } = await this.read(() => this.reader.read());
        if (!value) {
          this.over = true;
          break;
        }
        const some = value.subarray(0, size - got);
        new Uint8Array(buffer, got).set(some);
        got += some.length;
        if (some.length < value.length) this.left = value.subarray(some.length);
      }
      watch?.(got);
    }
    return new Uint8Array(buffer, 0, got);
  }

  /** Reads `size` more bytes, but leaves them to be taken: a connection nobody reads is hung up on. */
  async sip(size: number): Promise<Uint8Array> {
    const before = this.left ?? new Uint8Array(0);
    this.left = null;
    const more = await this.take(size);
    const all = new Uint8Array(before.length + more.length);
    all.set(before);
    all.set(more, before.length);
    this.left = all.length ? all : null;
    return all;
  }

  /** Reads past `size` bytes. */
  async skip(size: number): Promise<void> {
    for (let left = size; left > 0; ) {
      const { length } = await this.take(Math.min(MB, left));
      if (!length) throw new Trouble('link', 'It ended early');
      left -= length;
    }
  }

  stop(): void {
    this.stopped = true;
    this.reader.cancel().catch(() => {});
  }
}
