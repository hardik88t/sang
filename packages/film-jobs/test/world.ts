// A whole Sang's worth of film jobs, in memory: the database's side of it, a
// converter, and an object for each job that can be restarted at any moment.

import type { Book, FilmFacts } from '../src/book.ts';
import { type Ask, isOver, type JobNote } from '../src/job.ts';
import type { Clock } from '../src/ports.ts';
import { JobRunner } from '../src/runner.ts';
import { sure } from '../src/sure.ts';
import { CHUNK, type Converter, converter } from '../src/testing.ts';
import { type Held, LIMITS, type Limits, type Ports } from '../src/work.ts';
import type { ZipFilm } from '../src/zip.ts';
import { hurried, type MemoryBucket, type MemoryStore, memoryBucket, memoryStore, until } from './kit.ts';

const BUSY = new Set(['queued', 'running', 'waiting']);

export interface Film extends Partial<FilmFacts> {
  id: string;
  was?: string;
}

export interface Place {
  runner: JobRunner;
  store: MemoryStore;
  box: Converter;
  /** The object goes away and comes back, as Cloudflare does whenever it likes. */
  restart(): void;
  /** Counts what it writes down. */
  writes: number;
}

export interface World {
  bucket: MemoryBucket;
  clock: Clock;
  films: Map<string, Film>;
  notes: Map<string, JobNote>;
  /** Every state a job was told to be in, in order. */
  told: Map<string, string[]>;
  places: Map<string, Place>;
  /** How many jobs may run at once, and how many bytes there's room for. */
  atOnce: number;
  most: number;
  /** Converter seconds left this month, and how many of them aren't for making pictures again. */
  budget: number;
  spare: number;
  spent: number;
  reports: unknown[];
  /** Restarts a job's object right after it writes something down for the nth time. */
  restartAt: (job: string, write: number) => boolean;
  start(
    ask: Ask,
    more?: {
      film?: string;
      job?: string;
      parent?: string | null;
      held?: Held;
      hasBox?: boolean;
      setUp?: (box: Converter) => void;
    },
  ): Promise<string>;
  over(job: string): Promise<JobNote>;
  stop(): void;
}

export function world({ times = 2000, limits = {} }: { times?: number; limits?: Partial<Limits> } = {}): World {
  const clock = hurried(times);
  const bucket = memoryBucket();
  const running = new Set<string>();
  let on = true;
  let named = 0;

  const usesOf = (f: Film | undefined) =>
    f
      ? [
          f.file?.base,
          f.poster,
          f.half?.file.base,
          f.half?.tail?.file.base,
          ...(f.captions ?? []).map((c) => c.key),
        ].filter((x): x is string => Boolean(x))
      : [];
  const eraseRow = (name: string) => {
    for (const k of [...bucket.files.keys()]) if (k === name || k.startsWith(`${name}/`)) bucket.files.delete(k);
  };

  const book: Book = {
    async admit(job) {
      if (running.has(job.id)) return true;
      if (running.size >= w.atOnce) return false;
      running.add(job.id);
      return true;
    },
    async note(job) {
      w.notes.set(job.id, job);
      const told = w.told.get(job.id) ?? [];
      if (told.at(-1) !== job.state) told.push(job.state);
      w.told.set(job.id, told);
    },
    async ended(job) {
      await book.note(job);
      running.delete(job.id);
      if (job.kind === 'zip' && job.state === 'cancelled') {
        for (const n of w.notes.values())
          if (n.parent === job.id && BUSY.has(n.state)) await sure(w.places.get(n.id)).runner.cancel();
      }
      for (const n of w.notes.values())
        if (n.state === 'queued' || n.id === job.parent) await w.places.get(n.id)?.runner.nudge();
    },
    room: async (_film, bytes) => bytes <= w.most,
    async spend(_job, seconds) {
      w.spent += seconds;
      w.budget -= seconds;
      return w.budget > 0;
    },
    mayEncode: async () => w.budget > w.spare,
    async twin(film, print) {
      return [...w.films.values()].find((f) => f.id !== film && f.print === print)?.id ?? null;
    },
    async merge(film, twin) {
      w.films.delete(film);
      w.films.set(`${film}→${twin}`, { id: `${film}→${twin}` });
    },
    async film(id, facts) {
      const film = w.films.get(id);
      if (!film) return false;
      const before = usesOf(film);
      Object.assign(film, structuredClone(facts));
      const now = new Set(usesOf(film));
      for (const name of before) if (!now.has(name)) eraseRow(name);
      return true;
    },
    uses: async (film) => usesOf(w.films.get(film)),
    async unpack(zip, film: ZipFilm) {
      const name = `${zip.film}/${film.n}`;
      const before = [...w.notes.values()].find((n) => n.film === name);
      if (before) return { film: name, job: before.id };
      const job = await w.start(
        { kind: 'copy', source: { kind: 'entry', url: zip.url, film } },
        { film: name, parent: zip.job },
      );
      return { film: `${zip.film}/${film.n}`, job };
    },
    async jobs(ids) {
      return new Map(
        ids.flatMap((id) => {
          const n = w.notes.get(id);
          return n ? [[id, { state: n.state, step: n.step }] as const] : [];
        }),
      );
    },
  };

  function place(id: string, hasBox: boolean): Place {
    const store = memoryStore();
    const box = converter(bucket, clock);
    /** Once the object is gone, nothing it still had going does anything any more. */
    const fresh = () => {
      const life = { gone: false };
      const guard = <T extends object>(o: T): T =>
        new Proxy(o, {
          get(target, key) {
            const v = Reflect.get(target, key) as unknown;
            if (typeof v !== 'function') return v;
            return (...args: unknown[]) => {
              if (life.gone) return new Promise(() => {});
              const out = (v as (...a: unknown[]) => unknown).apply(target, args);
              if (target !== (store as object) || key !== 'put') return out;
              p.writes++;
              return Promise.resolve(out).then((x) => {
                if (life.gone || !w.restartAt(id, p.writes)) return x;
                p.restart();
                return new Promise(() => {});
              });
            };
          },
        });
      const ports: Ports = {
        store: guard(store),
        bucket: guard(bucket),
        book: guard(book),
        clock: guard(clock),
        box: hasBox ? guard(box) : null,
        secret: 'only for tests',
        site: {
          fetch: (url, init) => (life.gone ? new Promise(() => {}) : fetch(url, init as RequestInit)),
          anywhere: true,
        },
        report: (err) => {
          if (!life.gone) w.reports.push(err);
        },
      };
      const runner = new JobRunner(ports, { ...LIMITS, chunk: CHUNK, ...limits });
      void (async () => {
        while (on && !life.gone) {
          if (store.alarm !== null && store.alarm <= clock.now()) {
            store.alarm = null;
            // An alarm that throws is tried again.
            await runner.wake().catch((err: unknown) => {
              w.reports.push(err);
              store.alarm ??= clock.now() + 2000;
            });
          }
          await new Promise((r) => {
            setTimeout(r, 1);
          });
        }
      })();
      return {
        runner,
        die: () => {
          life.gone = true;
        },
      };
    };
    let now = fresh();
    const p: Place = {
      get runner() {
        return now.runner;
      },
      store,
      box,
      writes: 0,
      restart() {
        now.die();
        // An alarm that was being answered is given again.
        store.alarm = Math.min(store.alarm ?? Infinity, clock.now());
        now = fresh();
      },
    };
    return p;
  }

  const w: World = {
    bucket,
    clock,
    films: new Map(),
    notes: new Map(),
    told: new Map(),
    places: new Map(),
    atOnce: 10,
    most: Infinity,
    budget: 1e9,
    spare: 0,
    spent: 0,
    reports: [],
    restartAt: () => false,
    async start(ask, { film = 'film', job = `job${++named}`, parent = null, held, hasBox = true, setUp } = {}) {
      if (!w.films.has(film)) w.films.set(film, { id: film });
      const p = place(job, hasBox);
      setUp?.(p.box);
      w.places.set(job, p);
      await p.runner.start({ id: job, film, who: 'someone', parent, ask }, held ?? null);
      return job;
    },
    async over(job) {
      await until(() => {
        const n = w.notes.get(job);
        return Boolean(n && isOver(n.state) && !running.has(job));
      });
      return sure(w.notes.get(job));
    },
    stop: () => {
      on = false;
    },
  };
  return w;
}
