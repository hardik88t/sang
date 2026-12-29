import { type Copy, carry, half, hasSome, inflate, open, pull } from './copy.ts';
import { Fail, type FailureCode, lasting, messageOf, Trouble } from './failure.ts';
import { canGoOn, isOver, type Job, type JobNote, newJob, noteOf, type Step, type Work } from './job.ts';
import { captions, film, look, poster, publish } from './make.ts';
import { cuts, join, lookFirst, pieces, sound } from './remake.ts';
import { typeOf } from './sniff.ts';
import { mux, stream } from './stream.ts';
import { sure } from './sure.ts';
import { unpack } from './unpack.ts';
import { Ctx, type Held, LIMITS, type Limits, type Live, type Next, type Ports, Stopped } from './work.ts';

const WAITS = [2, 5, 15, 30, 60, 120, 300]; // seconds before each new try
const BEAT_MS = 4 * 60_000; // an alarm may run for 15 minutes
const IN_LINE_MS = 60_000; // someone waiting in line asks again this often, should nobody call
const KEEP_MS = 24 * 60 * 60_000; // a failed job that could go on is kept this long
const LINGER_MS = 60_000; // the others only for whoever is asking just now

type Do = (ctx: Ctx<never>) => Promise<Next>;
const steps: Record<Step, Do> = {
  open: open as Do,
  carry: carry as Do,
  pull: pull as Do,
  inflate: inflate as Do,
  stream: stream as Do,
  mux: mux as Do,
  half: half as Do,
  look: ((ctx: Ctx) => (ctx.work.kind === 'shrink' ? lookFirst(ctx as Ctx<never>) : look(ctx as Ctx<never>))) as Do,
  film: film as Do,
  captions: captions as Do,
  poster: poster as Do,
  cuts: cuts as Do,
  pieces: pieces as Do,
  sound: sound as Do,
  join: join as Do,
  unpack: unpack as Do,
};

/** Steps the film can do without: it's there already, and nobody should hear that they failed. */
const EXTRAS: Partial<Record<Step, Next>> = { captions: 'poster', poster: 'end' };
const EXTRA_TRIES = 2;

/** Why a film couldn't be made into an MP4, when that has nothing to do with the film. */
const NOT_ITS_FAULT = new Set<FailureCode>(['converter_down', 'budget_spent', 'storage_trouble', 'storage_full']);

/**
 * Runs one job, in the object that owns it. The work goes on by itself; the alarm
 * keeps the object awake meanwhile, and starts it again after a restart:
 *
 *   start, retry, cancel, drop   from a request. They answer at once
 *   nudge                        a place is free, or a zip's film is done
 *   wake                         from the alarm, and only from there
 */
export class JobRunner {
  private job: Job | null = null;
  private working: Promise<void> | null = null;
  private stop = new AbortController();
  private readonly live: Live = { held: null, taker: null };

  private readonly ports: Ports;
  private readonly limits: Limits;

  constructor(ports: Ports, limits: Limits = LIMITS) {
    this.ports = ports;
    this.limits = limits;
  }

  async load(): Promise<Job | null> {
    if (!this.job) {
      const kept = await this.ports.store.get<Job>('job');
      this.job ??= kept ?? null;
    }
    return this.job;
  }

  async note(): Promise<JobNote | null> {
    const job = await this.load();
    return job && noteOf(job);
  }

  /** `held`: the link is open already, and may not open again. */
  async start(ask: Omit<Parameters<typeof newJob>[0], 'now'>, held: Held | null = null): Promise<JobNote> {
    const before = await this.load();
    if (before) {
      held?.taker.stop();
      return noteOf(before);
    }
    this.live.held = held;
    this.job = newJob({ ...ask, now: this.ports.clock.now() });
    return this.begin(this.job);
  }

  /** Goes on with a failed job from where it stopped. False when it can't. */
  async retry(): Promise<boolean> {
    const job = await this.load();
    await this.working;
    if (!job || !canGoOn(job)) return false;
    Object.assign(job, { state: 'queued', tries: 0, why: null, detail: null, endedAt: null, settled: false });
    this.stop = new AbortController();
    await this.begin(job);
    return true;
  }

  private async begin(job: Job): Promise<JobNote> {
    const { store, book, clock } = this.ports;
    await store.put('job', job);
    await store.setAlarm(clock.now());
    await book.note(noteOf(job));
    return noteOf(job);
  }

  /** Calls it off. False when it was over already: whichever end is written down first stands. */
  async cancel(): Promise<boolean> {
    const job = await this.load();
    // Giving up on a failed job that's kept for going on clears it.
    if (!job || (isOver(job.state) && !canGoOn(job))) return false;
    this.stop.abort();
    Object.assign(job, {
      state: 'cancelled',
      why: null,
      detail: null,
      wakeAt: null,
      endedAt: this.ports.clock.now(),
      settled: false,
    });
    await this.begin(job); // the alarm clears up, once the last bytes have landed
    return true;
  }

  /** The film is deleted, or its owner is: nothing it made may be left. Whoever calls this forgets the job too. */
  async drop(): Promise<void> {
    const job = await this.load();
    this.stop.abort();
    await this.working;
    if (!job) return;
    this.letGo();
    await this.ports.box?.down();
    await this.clear(job, []);
    await this.forget();
  }

  async nudge(): Promise<void> {
    const job = await this.load();
    if (job && !this.working && (job.state === 'queued' || (job.state === 'running' && job.work.kind === 'zip')))
      await this.ports.store.setAlarm(this.ports.clock.now());
  }

  /** Comes back when there's nothing to do for now, or it's time for the next beat. */
  async wake(): Promise<void> {
    const job = await this.load();
    if (!job) return;
    if (isOver(job.state)) {
      await this.after(job);
      return;
    }
    const { store, clock } = this.ports;
    if (!this.working) {
      if (job.state === 'waiting' && sure(job.wakeAt) > clock.now()) {
        await store.setAlarm(sure(job.wakeAt));
        return;
      }
      if (!(await this.mayRun(job))) return;
      this.working = this.work(job, this.stop.signal).finally(() => {
        this.working = null;
      });
    }
    // Set now, not at the end: if this object goes away halfway, the alarm brings it back.
    await store.setAlarm(clock.now() + BEAT_MS + 10_000);
    const beat = new AbortController();
    const more = await Promise.race([
      this.working?.then(() => false),
      clock.sleep(BEAT_MS, beat.signal).then(() => true),
    ]);
    beat.abort();
    if (more) await store.setAlarm(clock.now());
  }

  /** Its turn, unless every place is taken. */
  private async mayRun(job: Job): Promise<boolean> {
    const { store, clock, book } = this.ports;
    const { signal } = this.stop;
    if (job.state === 'queued') {
      // Before anything else, so that whatever happens next, it's asked again.
      await store.setAlarm(clock.now() + IN_LINE_MS);
      if (!(await book.admit(noteOf(job)))) return false;
      if (signal.aborted) return false; // called off meanwhile: its alarm is set
      job.startedAt ??= clock.now();
    }
    if (job.state !== 'running') {
      Object.assign(job, { state: 'running', wakeAt: null });
      await store.put('job', job);
      await book.note(noteOf(job));
    }
    return !signal.aborted;
  }

  private async work(job: Job, signal: AbortSignal): Promise<void> {
    const ctx = new Ctx<Work>(job, this.ports, this.limits, signal, this.live);
    try {
      for (;;) {
        const next = await this.step(ctx);
        if (!next) return;
        if (next === 'end') {
          await this.end(job, 'done');
          return;
        }
        if (typeof next === 'object') {
          await this.ports.store.setAlarm(this.ports.clock.now() + next.later);
          return;
        }
        job.step = next;
        job.tries = 0;
        await ctx.save();
      }
    } catch (err) {
      // Its own storage or the database said no. The alarm starts it again from the last thing written down.
      if (!signal.aborted) this.ports.report(err);
    }
  }

  /** One step, and what comes after it. Nothing when it has ended, or goes on later by itself. */
  private async step(ctx: Ctx): Promise<Next | null> {
    const { job, signal } = ctx;
    try {
      const next = await steps[job.step](ctx as Ctx<never>);
      ctx.check();
      return next;
    } catch (err) {
      if (signal.aborted || err instanceof Stopped) return null;
      const extra = EXTRAS[job.step];
      const detail = messageOf(err);
      if (!(err instanceof Fail)) {
        if (!(err instanceof Trouble)) this.ports.report(err);
        if (job.tries < (extra ? EXTRA_TRIES : WAITS.length)) {
          await this.waitFor(job, sure(WAITS[job.tries++]) * 1000, detail);
          return null;
        }
      }
      if (extra) return extra;
      const why: FailureCode =
        err instanceof Fail ? err.code : err instanceof Trouble ? lasting[err.from] : 'converter_down';
      const other = ctx.work.kind === 'copy' ? await this.instead(ctx as unknown as Copy, why, detail) : null;
      if (!other) await this.end(job, 'failed', why, detail);
      return other;
    }
  }

  /** What can still be made of a film whose copying went wrong. */
  private async instead(ctx: Copy, why: FailureCode, detail: string): Promise<Next | null> {
    const {
      job: { step },
      work,
    } = ctx;
    if (step === 'pull' && why !== 'storage_full' && (await hasSome(ctx))) {
      work.ended = { why, detail };
      return 'half';
    }
    // As it came, some devices play it: better than nothing, and `note` says why.
    if (
      !work.final &&
      work.raw &&
      ['look', 'film', 'cuts', 'pieces', 'sound', 'join'].includes(step) &&
      NOT_ITS_FAULT.has(why)
    ) {
      await publish(ctx, {
        file: work.remake?.from ?? work.raw,
        type: typeOf(sure(work.format)),
        look: work.look ?? null,
        seconds: work.look?.seconds || null,
        note: why,
      });
      return 'end';
    }
    return null;
  }

  private async waitFor(job: Job, ms: number, detail: string): Promise<void> {
    const { store, clock, book } = this.ports;
    Object.assign(job, { state: 'waiting', wakeAt: clock.now() + ms, detail });
    await store.put('job', job);
    await store.setAlarm(sure(job.wakeAt));
    await book.note(noteOf(job));
  }

  private async end(
    job: Job,
    state: 'done' | 'failed',
    why: FailureCode | null = null,
    detail: string | null = null,
  ): Promise<void> {
    if (isOver(job.state)) return;
    Object.assign(job, {
      state,
      why,
      detail,
      wakeAt: null,
      endedAt: this.ports.clock.now(),
      ...(state === 'done' ? { pct: 100 } : {}),
    });
    await this.ports.store.put('job', job);
    await this.settle(job);
  }

  // ---------- Once it's over ----------

  /** From the alarm: clears up if that isn't done yet, and in the end forgets it all. */
  private async after(job: Job): Promise<void> {
    await this.working; // called off a moment ago: what was being written has to land first
    if (!job.settled) {
      await this.settle(job);
      return;
    }
    const { store, clock } = this.ports;
    const until = sure(job.endedAt) + (canGoOn(job) ? KEEP_MS : LINGER_MS);
    if (clock.now() < until) {
      await store.setAlarm(until);
      return;
    }
    if (canGoOn(job)) await this.clear(job, await this.ports.book.uses(job.film));
    await this.forget();
  }

  /** Clears up, and tells. Done again from the start if this object goes away halfway. */
  private async settle(job: Job): Promise<void> {
    const { store, clock, book, box } = this.ports;
    await store.setAlarm(clock.now() + 30_000);
    this.letGo();
    await box?.down();
    if (!canGoOn(job)) await this.clear(job, await book.uses(job.film));
    await book.ended(noteOf(job));
    job.settled = true;
    await store.put('job', job);
    await store.setAlarm(sure(job.endedAt) + (canGoOn(job) ? KEEP_MS : LINGER_MS));
  }

  private letGo(): void {
    this.live.held?.taker.stop();
    this.live.taker?.stop();
    Object.assign(this.live, { held: null, taker: null });
  }

  /** Deletes what the job made and the film doesn't use. */
  private async clear(job: Job, used: string[]): Promise<void> {
    const ctx = new Ctx(job, this.ports, this.limits, new AbortController().signal, this.live);
    const kept = new Set(used);
    for (const name of job.made) if (!kept.has(name)) await ctx.erase(name);
    await ctx.erase(`work/${job.id}`);
    // A new link brought more of a film that had stopped partway, and was then called off.
    const had = job.work.kind === 'copy' ? job.work.half : null;
    if (had && kept.has(had.file.base) && job.state !== 'done') await ctx.erase(had.file.base, had.came);
  }

  private async forget(): Promise<void> {
    await this.ports.store.deleteAlarm();
    await this.ports.store.deleteAll();
    this.job = null;
  }
}
