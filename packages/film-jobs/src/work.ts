// What every step of a job works with: its checkpoint, its files, the
// converter, and the signal that it's to stop.
import type { Book } from './book.ts';
import type { Input, Made, Task, TaskStatus } from './converter-contract.ts';
import { Fail, messageOf, Trouble } from './failure.ts';
import { CHUNK, type File, keyOf } from './file.ts';
import { type Job, noteOf, type Step, type Work } from './job.ts';
import type { Box, BoxSize, Bucket, Clock, Store } from './ports.ts';
import type { Answer, SiteOptions } from './site.ts';
import type { Taker } from './taker.ts';

export interface Ports {
  store: Store;
  bucket: Bucket;
  book: Book;
  clock: Clock;
  site: SiteOptions;
  /** Something only this Sang knows. */
  secret: string;
  /** Null where there's no converter. */
  box: Box | null;
  /** Something nobody expected: for the log. */
  report(err: unknown): void;
}

export interface Limits {
  chunk: number;
  /** Less film than this isn't worth keeping when a link stops, in seconds. */
  worthKeeping: number;
  /** A film is made smaller in pieces of about this many seconds. */
  pieceSeconds: number;
  stallMs: number;
  /** The converter is started over when it gets nowhere for this long. */
  stuckMs: number;
  /** No film may be bigger, in bytes. */
  biggest: number;
}

export const LIMITS: Limits = {
  chunk: CHUNK,
  worthKeeping: 600,
  pieceSeconds: 180,
  stallMs: 20_000,
  stuckMs: 180_000,
  biggest: 20e9,
};

/** The job was called off, or this object is going away: nothing more may be written. */
export class Stopped extends Error {}

/** It goes on later, though nothing went wrong. */
export interface Later {
  later: number;
}
export type Next = Step | 'end' | Later;

/** A link that's open already, with its film coming in: some open only once. */
export interface Held {
  url: string;
  answer: Answer;
  taker: Taker;
}

/** Open connections, which live only as long as this object does. */
export interface Live {
  held: Held | null;
  taker: Taker | null;
}

const TELL_MS = 2_000;
const MOST_PAUSE = 4_000;
const COUNT_MS = 60_000;
export const CPUS: Record<BoxSize, number> = { small: 1, large: 8, less: 4 };
const haveKey = (base: string) => `have:${base}`;

export class Ctx<W extends Work = Work> {
  private toldAt = 0;
  private toldPct = -1;

  readonly job: Job<W>;
  readonly ports: Ports;
  readonly limits: Limits;
  readonly signal: AbortSignal;
  readonly live: Live;

  constructor(job: Job<W>, ports: Ports, limits: Limits, signal: AbortSignal, live: Live) {
    this.job = job;
    this.ports = ports;
    this.limits = limits;
    this.signal = signal;
    this.live = live;
  }

  get work(): W {
    return this.job.work;
  }

  // ---------- The checkpoint ----------

  /** Everything stops here once the job is called off. */
  check(): void {
    if (this.signal.aborted) throw new Stopped();
  }

  /** Writes down where the job is. */
  async save(): Promise<void> {
    this.check();
    await this.ports.store.put('job', this.job);
  }

  /** It got somewhere, so whatever went wrong before is over. */
  moved(): void {
    this.job.tries = 0;
  }

  /** How far it is: told to the pages every couple of seconds, no more. */
  async progress(pct: number): Promise<void> {
    this.job.pct = Math.max(0, Math.min(99, Math.floor(pct)));
    const now = this.ports.clock.now();
    if (this.job.pct === this.toldPct || now - this.toldAt < TELL_MS) return;
    this.toldAt = now;
    this.toldPct = this.job.pct;
    this.check();
    await this.ports.book.note(noteOf(this.job));
  }

  // ---------- Files ----------

  /** A name nothing has had yet, for something only the job needs. It all goes when the job ends. */
  scrap(what: string): string {
    return `work/${this.job.id}/${++this.job.count}-${what}`;
  }

  /** A name nothing has had yet, for something the film may end up with. */
  name(what: string): string {
    const key = `films/${this.job.film}/${this.job.id}-${++this.job.count}-${what}`;
    this.job.made.push(key);
    return key;
  }

  async room(bytes: number): Promise<void> {
    if (!(await this.ports.book.room(this.job.film, bytes))) throw new Fail('storage_full');
  }

  /** Something in the bucket, which now and then says "try again". */
  async stored<T>(what: () => Promise<T>): Promise<T> {
    for (let tries = 0; ; tries++) {
      this.check();
      try {
        return await what();
      } catch (err) {
        this.check();
        if (err instanceof Fail || err instanceof Trouble) throw err;
        if (tries >= 4) throw new Trouble('storage', messageOf(err));
        await this.ports.clock.sleep(250 * 2 ** tries, this.signal);
      }
    }
  }

  /** Which objects of a file are here, from 0. */
  async have(base: string): Promise<Set<number>> {
    const marks = (await this.ports.store.get<string>(haveKey(base))) ?? '';
    return new Set([...marks].flatMap((c, n) => (c === '1' ? [n] : [])));
  }

  async setHave(base: string, have: ReadonlySet<number>): Promise<void> {
    this.check();
    const marks = Array.from({ length: have.size ? Math.max(...have) + 1 : 0 }, (_, n) =>
      have.has(n) ? '1' : '0',
    ).join('');
    await this.ports.store.put(haveKey(base), marks);
  }

  /** Keeps object `n` of a file, and writes down that it's there. */
  async put(base: string, n: number, bytes: Uint8Array, have: Set<number>): Promise<void> {
    await this.stored(() => this.ports.bucket.put(keyOf(base, n), bytes));
    have.add(n);
    await this.setHave(base, have);
  }

  /** An object, or a row of them, that nobody needs. With `from`: only those of the row from there on. */
  async erase(name: string, from = 0): Promise<void> {
    const { bucket, store } = this.ports;
    let cursor: string | undefined;
    do {
      const page = await this.stored(() => bucket.list({ prefix: `${name}/`, ...(cursor ? { cursor } : {}) }));
      const keys = page.objects.map((o) => o.key).filter((k) => !from || k >= keyOf(name, from));
      if (keys.length) await this.stored(() => bucket.delete(keys));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    if (from) return;
    await this.stored(() => bucket.delete([name]));
    await store.delete([haveKey(name)]);
  }

  // ---------- The converter ----------

  /**
   * Has the converter do one task, and waits for it. After a restart of this
   * object the task goes on where it was; after one of the converter it has to
   * start again, which counts as a try. `task` is only called when it starts, so
   * the names it gives out are given out once.
   *
   * What it made is for the step to write down together with whatever comes next:
   * a restart before that asks the converter again, which still knows.
   */
  async ask(
    name: string,
    task: (out: string) => Task,
    {
      out = null,
      size = 'small',
      onPct,
    }: { out?: (() => string) | null; size?: BoxSize; onPct?: (pct: number) => Promise<void> } = {},
  ): Promise<Made> {
    const {
      job,
      ports: { box, clock, book },
    } = this;
    if (!box) throw new Fail('converter_off');
    if (job.asked && job.asked.name !== name) await this.unask();
    if (!(await book.spend(job.id, 0))) throw new Fail('budget_spent');
    const fresh = !job.asked;
    job.asked ??= { id: `${job.id}-${++job.count}`, name, out: out?.() ?? null };
    const { asked } = job;
    if (fresh) await this.save();

    const trouble = async (why: string): Promise<never> => {
      await this.unask();
      throw new Trouble('converter', why);
    };
    const call = async (method: string, body?: string): Promise<Response | string> => {
      try {
        return await box.ask(`/tasks/${asked.id}`, {
          method,
          ...(body ? { body } : {}),
          signal: AbortSignal.timeout(20_000),
        });
      } catch (err) {
        this.check();
        return messageOf(err);
      }
    };

    try {
      await box.up(size);
    } catch (err) {
      this.check();
      return trouble(`It didn’t start (${messageOf(err)})`);
    }
    this.check();
    if (fresh) {
      const sent = await call('PUT', JSON.stringify(task(asked.out ?? '')));
      if (typeof sent === 'string' || !sent.ok)
        return trouble(typeof sent === 'string' ? sent : `It answered ${sent.status}`);
      await sent.body?.cancel();
    }

    let counted = clock.now();
    const count = async () => {
      const now = clock.now();
      const seconds = (now - counted) / 1000;
      counted = now;
      return book.spend(job.id, seconds * CPUS[size]);
    };
    let movedAt = counted;
    let moved = -1;
    let silent = 0;
    try {
      for (let pause = 100; ; pause = Math.min(MOST_PAUSE, pause * 1.4)) {
        const res = await call('GET');
        this.check();
        if (typeof res === 'string') {
          if (++silent > 10) return await trouble(res);
          await clock.sleep(1000 * silent, this.signal);
          continue;
        }
        silent = 0;
        if (res.status === 404) {
          await res.body?.cancel();
          return await trouble('It started over');
        }
        const now = (await res.json()) as TaskStatus;
        if (now.state === 'done') {
          job.asked = null;
          return now.made;
        }
        if (now.state === 'failed') {
          if (!now.code) return await trouble(now.error);
          await this.unask();
          throw new Fail(now.code, now.error);
        }
        if (now.moved !== moved) {
          moved = now.moved;
          movedAt = clock.now();
        }
        // It says it's running, and gets nowhere: that would go on, and cost, for ever.
        if (clock.now() - movedAt > this.limits.stuckMs) {
          await box.down();
          return await trouble('It got stuck');
        }
        await onPct?.(now.pct);
        if (clock.now() - counted > COUNT_MS && !(await count())) {
          await box.down();
          await this.unask();
          throw new Fail('budget_spent');
        }
        await clock.sleep(pause, this.signal);
        this.check();
      }
    } finally {
      await count();
    }
  }

  /** What the converter was asked counts for nothing any more. */
  private async unask(): Promise<void> {
    const {
      job,
      ports: { box },
    } = this;
    if (!job.asked) return;
    const { id, out } = job.asked;
    job.asked = null;
    await this.save();
    await box?.ask(`/tasks/${id}`, { method: 'DELETE', signal: AbortSignal.timeout(5_000) }).then(
      (r) => r.body?.cancel(),
      () => {},
    );
    if (out) await this.erase(out);
  }
}

/** All of a file, as the converter reads it. */
export const whole = (file: File): Input => ({ size: file.size, spans: [{ ...file, at: 0 }] });

/** Which files are a job's: its own work, the film it works on, and the one that's made from. */
export interface Reach {
  id: string;
  film: string;
  /** Null when it's made from no other film. It may be read, not changed. */
  of: string | null;
}
export const reachOf = ({ id, film, work }: Job): Reach => ({ id, film, of: work.kind === 'shrink' ? work.of : null });

/** What the converter may do for a job: read those, and change only what this job made. */
export const mayReach = ({ id, film, of }: Reach, method: string, key: string): boolean =>
  key.startsWith(`work/${id}/`) ||
  key.startsWith(`films/${film}/${id}-`) ||
  (method === 'GET' && [film, of].some((one) => one !== null && key.startsWith(`films/${one}/`)));
