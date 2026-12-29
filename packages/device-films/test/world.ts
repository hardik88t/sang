import type { Timers } from '@sang/kit';
import {
  type Answer,
  type Disk,
  type Known,
  Loader,
  PIECE,
  patient,
  type Run,
  type Sink,
  Trouble,
} from '../src/index.ts';

export const MB = 1024 * 1024;
export const forever = new Promise<never>(() => {});
const nothing = async () => {};
/** The film's bytes can be told from their place, so a wrong one shows. */
export const byteAt = (at: number, version = 1): number =>
  (at * 31 + (at >> 8) * 7 + (at >> 16) * 13 + version * 101) & 255;
const made = new Map<string, Uint8Array>();
/** The film's `n`th MB. Made once, since a test reads a lot of film. */
function megabyte(n: number, version: number): Uint8Array {
  const name = `${n}/${version}`;
  let bytes = made.get(name);
  if (!bytes) {
    bytes = new Uint8Array(MB);
    for (let i = 0; i < MB; i++) bytes[i] = byteAt(n * MB + i, version);
    made.set(name, bytes);
  }
  return bytes;
}

/** Time that goes from one thing that's due to the next, with everything settled in between. */
export class Clock implements Timers {
  #now = 1_000_000;
  readonly #jobs = new Set<{ at: number; run: () => void }>();
  now = () => this.#now;
  after = (ms: number, run: () => void) => {
    const job = { at: this.#now + ms, run };
    this.#jobs.add(job);
    return () => void this.#jobs.delete(job);
  };
  /** A closed laptop, or a phone in a pocket: whatever was due meanwhile is late. */
  sleep(ms: number) {
    this.#now += ms;
  }
  async pass(ms: number, until: () => boolean) {
    const end = this.#now + ms;
    await settle();
    while (!until()) {
      let next: { at: number; run: () => void } | null = null;
      for (const job of this.#jobs) if (job.at <= end && (!next || job.at < next.at)) next = job;
      if (!next) break;
      this.#jobs.delete(next);
      this.#now = Math.max(this.#now, next.at);
      next.run();
      await settle();
    }
    if (!until()) this.#now = end;
  }
}

export type Fault =
  | { status: number; retryAfter?: number }
  | 'no-answer'
  | 'silent'
  | 'whole'
  /** Another file, of this size or the same one. */
  | { changed: number }
  /** Says yes at once, and sends the first byte so many ms later. */
  | { seeks: number }
  /** So many bytes, then the connection breaks or goes silent. */
  | { breaks: number }
  | { stops: number };

export interface AskedFor {
  url: string;
  from: number;
  to: number | null;
  sent: number;
}

/** A film's site, a disk and a clock. Bytes come at `speed` a second. */
export class World {
  readonly timers: Clock;
  readonly asked: AskedFor[] = [];
  readonly files = new Map<number, Uint8Array>();
  readonly whole = new Set<number>();
  readonly #size: number;
  readonly #lengths = new Map<number, number>();
  speed = 10 * MB;
  /** Before each answer, in ms. */
  delay = 100;
  chunk = 256 * 1024;
  etag: string | null = '"one"';
  /** Google doesn't let a page see the range. */
  hidesRange = false;
  fault: (asked: AskedFor, n: number) => Fault | undefined = () => undefined;
  /** Its disk doesn't answer any more. */
  hangs = false;
  space = Number.POSITIVE_INFINITY;
  fits = (bytes: number) => this.used + bytes <= this.space;
  /** What other films can give back. */
  others = 0;
  addresses = ['https://films.test/a'];
  changes = 0;

  constructor(size: number, timers = new Clock()) {
    this.#size = size;
    this.timers = timers;
  }

  loader(known: Partial<Known> = {}): Loader {
    return new Loader(
      { size: this.#size, etag: null, site: null, have: [], ...known },
      {
        timers: this.timers,
        disk: patient({ ...this.disk, flush: nothing, close: nothing, remove: nothing }, this.timers),
        address: async (stale) => {
          if (stale && stale === this.addresses[0] && this.addresses.length > 1) this.addresses.shift();
          return this.addresses[0] ?? '';
        },
        get: this.get,
        makeRoom: async () => {
          const more = this.others > 0;
          this.space += this.others;
          this.others = 0;
          return more;
        },
        changed: () => {
          this.changes++;
        },
      },
    );
  }

  readonly disk: Disk = {
    write: async (piece, at, bytes) => {
      if (this.hangs) await forever;
      if (this.whole.has(piece)) throw new Error(`Piece ${piece} was finished`);
      if (!this.fits(bytes.length)) throw new Trouble('full');
      const file = this.files.get(piece) ?? new Uint8Array(PIECE);
      file.set(bytes, at);
      this.files.set(piece, file);
      this.#lengths.set(piece, Math.max(this.#lengths.get(piece) ?? 0, at + bytes.length));
    },
    read: async (piece, at, length) => {
      if (this.hangs) await forever;
      const bytes = this.files.get(piece)?.slice(at, at + length);
      if (!bytes || at + length > (this.#lengths.get(piece) ?? 0))
        throw new Error(`${length} bytes at ${at} of piece ${piece} aren't here`);
      return bytes;
    },
    finish: async (piece) => {
      if (this.hangs) await forever;
      this.whole.add(piece);
    },
    drop: async (piece) => {
      if (this.hangs) await forever;
      this.files.delete(piece);
      this.#lengths.delete(piece);
      this.whole.delete(piece);
    },
  };
  get used(): number {
    return [...this.#lengths.values()].reduce((sum, length) => sum + length, 0);
  }

  get = async (url: string, from: number, to: number | null, signal: AbortSignal): Promise<Answer> => {
    const asked: AskedFor = { url, from, to, sent: 0 };
    this.asked.push(asked);
    const fault = this.fault(asked, this.asked.length);
    if (fault === 'silent') return this.#never(signal);
    await this.#wait(this.delay, signal);
    if (fault === 'no-answer') throw new TypeError('Failed to fetch');
    const kind: Partial<Record<'changed' | 'status' | 'retryAfter' | 'breaks' | 'stops' | 'seeks', number>> =
      typeof fault === 'object' ? fault : {};
    const version = kind.changed ? 2 : 1;
    const size = kind.changed ?? this.#size;
    const status = kind.status ?? (fault === 'whole' ? 200 : 206);
    const start = fault === 'whole' ? 0 : from;
    const end = fault === 'whole' || to === null ? size : Math.min(to, size);
    const headers: Record<string, string> = {
      ...(status < 300 && { 'content-length': String(end - start) }),
      ...(status === 206 && !this.hidesRange && { 'content-range': `bytes ${start}-${end - 1}/${size}` }),
      ...(this.etag && !this.hidesRange && { etag: version === 1 ? this.etag : '"two"' }),
      ...(kind.retryAfter && { 'retry-after': String(kind.retryAfter) }),
    };
    const most = kind.breaks ?? kind.stops ?? Number.POSITIVE_INFINITY;
    return {
      status,
      header: (name) => headers[name] ?? null,
      body: this.#body(
        asked,
        { start, end, most, version, silent: kind.stops !== undefined, seeks: kind.seeks },
        signal,
      ),
    };
  };

  async *#body(
    asked: AskedFor,
    {
      start,
      end,
      most,
      version,
      silent,
      seeks = 0,
    }: { start: number; end: number; most: number; version: number; silent: boolean; seeks: number | undefined },
    signal: AbortSignal,
  ) {
    await this.#wait(seeks, signal);
    for (let at = start; at < end; ) {
      if (at - start >= most) {
        if (silent) await this.#never(signal);
        throw new TypeError('network error');
      }
      const next = Math.min(at + this.chunk, end, start + most, (Math.floor(at / MB) + 1) * MB);
      await this.#wait(((next - at) * 1000) / this.speed, signal);
      asked.sent += next - at;
      yield megabyte(Math.floor(at / MB), version).slice(at % MB, ((next - 1) % MB) + 1);
      at = next;
    }
  }

  #never = (signal: AbortSignal) => this.#wait(Number.POSITIVE_INFINITY, signal) as Promise<never>;
  /** As a real request does, it ends at once when nobody wants it any more. */
  async #wait(ms: number, signal: AbortSignal) {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const stop = this.timers.after(ms, resolve);
      signal.addEventListener('abort', () => {
        stop();
        reject(new Error('aborted'));
      });
    });
  }

  /** Lets `ms` go by, or less when `until` holds before. */
  pass = (ms: number, until: () => boolean = () => false) => this.timers.pass(ms, until);

  /** Every byte that is said to be here is here and right. */
  wrong(have: readonly Run[]): string | null {
    for (const [from, to] of have)
      for (let at = from; at < to; at += at % 4096 === 0 && at + 4096 < to ? 4093 : 1) {
        const found = this.files.get(Math.floor(at / PIECE))?.[at % PIECE];
        if (found !== byteAt(at)) return `byte ${at} is ${found}, not ${byteAt(at)}`;
      }
    return null;
  }
}

/** Everything that can go on without time passing. */
export const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A player that reads on from a place as fast as it's given bytes. */
export class Player implements Sink {
  readonly #stop = new AbortController();
  readonly from: number;
  at: number;
  passed: number | null = null;
  ended = false;
  wrong: string | null = null;
  /** Holds back until it's called, when set. */
  most = Number.POSITIVE_INFINITY;
  #more: (() => void) | null = null;

  constructor(loader: Loader, from: number, to: number, most = Number.POSITIVE_INFINITY) {
    this.from = from;
    this.at = from;
    this.most = most;
    void loader.read(from, to, this, this.#stop.signal).then(() => {
      this.ended = true;
    });
  }
  async give(bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; i += 1021)
      if (bytes[i] !== byteAt(this.at + i)) this.wrong ??= `byte ${this.at + i} is wrong`;
    this.at += bytes.length;
    if (this.at - this.from >= this.most)
      await new Promise<void>((resolve) => {
        this.#more = resolve;
      });
  }
  pass(at: number) {
    this.passed = at;
  }
  want(more: number) {
    this.most = this.at - this.from + more;
    this.#more?.();
  }
  stop() {
    this.#stop.abort();
    this.#more?.();
  }
}
