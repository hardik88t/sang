import { DurableObject } from 'cloudflare:workers';
import { type Ask, type Held, type JobNote, JobRunner, type Ports, reachOf, realClock } from '@sang/film-jobs';
import type { Env } from '../core/env.ts';
import { bookOf } from './book.ts';
import { CONVERTER, keepUp } from './converter.ts';
import { HOLD, type Looked, lookAt } from './hold.ts';
import { report } from './jobs.ts';

const DRIVE = 'https://www.googleapis.com/drive/v3';

export interface NewJob {
  id: string;
  /** In `kept`. */
  film: string;
  /** The account that asked, by its number. */
  who: string;
  ask: Ask;
  /** Sang's own address: Google sends films only to who comes from there. */
  site: string;
}

/**
 * One long piece of work on one film: Cloudflare's side of `JobRunner`, which knows what to do and when. The alarm
 * keeps it going, and wakes it up again after a restart.
 */
export class FilmJob extends DurableObject<Env> {
  #runner: Promise<JobRunner> | null = null;
  /** A link that may open only once, and what tells the alarm that somebody took it. */
  #held: { open: Held; until: number; taken: PromiseWithResolvers<void>; sip: Promise<unknown> } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => keepUp(ctx));
  }

  /** Made when it's first needed: it has to know the site, which is in the object's storage after a restart. */
  #job(): Promise<JobRunner> {
    this.#runner ??= this.#make();
    return this.#runner;
  }
  async #make(): Promise<JobRunner> {
    const { env, ctx } = this;
    if (!env.FILMS || !env.SITE_SECRET) throw new Error('This Sang keeps no films');
    const site = (await ctx.storage.get<string>('site')) ?? '';
    const reach = async () => {
      const job = await runner.load();
      if (!job) throw new Error('There is no job');
      return reachOf(job);
    };
    const ports: Ports = {
      store: ctx.storage,
      bucket: env.FILMS,
      book: bookOf(env),
      clock: realClock,
      site: {
        fetch: (url, init) => fetch(url, init),
        ...(env.DRIVE_KEY ? { drive: { api: DRIVE, key: env.DRIVE_KEY, referer: `${site}/` } } : {}),
      },
      secret: `film-print\n${env.SITE_SECRET}`,
      box: CONVERTER.of(ctx, reach),
      report: report('job'),
    };
    const runner = new JobRunner(ports);
    return runner;
  }

  /** Asks a link what it is. One that may not open again stays open for a while, for a job that begins here. */
  async look(link: string): Promise<Looked> {
    return lookAt(link, async (open) => {
      const until = Date.now() + HOLD.ms;
      this.#held = { open, until, taken: Promise.withResolvers(), sip: Promise.resolve() };
      await this.ctx.storage.setAlarm(Date.now());
      return until;
    });
  }

  async begin({ site, ...job }: NewJob): Promise<void> {
    const { source } = job.ask.kind === 'copy' ? job.ask : { source: null };
    const held = this.#held;
    this.#held = null;
    // It reads one thing at a time.
    await held?.sip;
    held?.taken.resolve();
    const isIt = source?.kind === 'link' && source.url === held?.open.url;
    if (!isIt) held?.open.taker.stop();
    await this.ctx.storage.put('site', site);
    await (await this.#job()).start(job, isIt ? held.open : null);
  }

  /** The alarm keeps this object here meanwhile. A site hangs up on who reads nothing, so a little is read now and then. */
  async #hold(): Promise<void> {
    while (this.#held && Date.now() < this.#held.until) {
      const { open, taken, sip } = this.#held;
      await sip;
      await Promise.race([taken.promise, scheduler.wait(HOLD.everyMs)]);
      if (!this.#held) return;
      this.#held.sip = open.taker.sip(HOLD.bytes).catch(() => this.#letGo());
    }
    this.#letGo();
  }
  #letGo() {
    this.#held?.open.taker.stop();
    this.#held = null;
  }

  /** Calls it off. False when it was over already. */
  async cancel(): Promise<boolean> {
    return (await this.#job()).cancel();
  }

  /** Its film is deleted: stops, and clears up all it made. */
  async drop(): Promise<void> {
    await (await this.#job()).drop();
  }

  /** There may be a place for it now. */
  async nudge(): Promise<void> {
    await (await this.#job()).nudge();
  }

  /** What it says of itself; null when it knows of no job. */
  async note(): Promise<JobNote | null> {
    return (await this.#job()).note();
  }

  override async alarm(): Promise<void> {
    if (this.#held) return this.#hold();
    await (await this.#job()).wake();
  }
}
