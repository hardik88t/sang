// Making a film smaller the way Sang does: with its own film job (packages/film-jobs), which asks the converter for one
// thing after another. The database around it is made up.
import { type Ask, type Book, type FilmFacts, type JobNote, JobRunner, LIMITS } from '@sang/film-jobs';
import type { File, Goal, Input } from '@sang/film-jobs/converter';
import { hurried, memoryStore } from '../../../packages/film-jobs/test/kit.ts';
import type { Container } from './container.ts';
import type { Lab } from './kit.ts';

export interface Shrinking {
  runner: JobRunner;
  /** Once it's over, and cleared up. */
  over: Promise<{ note: JobNote; facts: Partial<FilmFacts> }>;
}

export const fileOf = (input: Input): File => {
  const [file] = input.spans;
  if (!file) throw new Error('There’s no film');
  const { base, size, head, chunk } = file;
  return { base, size, head, chunk };
};

export function shrink({ bucket }: Lab, box: Container, film: Input, goal: Goal, { pieceSeconds = 4 } = {}): Shrinking {
  const clock = hurried(20);
  const store = memoryStore();
  const facts: Partial<FilmFacts> = {};
  const notes: JobNote[] = [];
  const nobody = async () => null;
  const book: Book = {
    admit: async () => true,
    note: async (it) => {
      notes.push(it);
    },
    ended: async (it) => {
      notes.push(it);
    },
    room: async () => true,
    spend: async () => true,
    mayEncode: async () => true,
    twin: nobody,
    merge: async () => {},
    film: async (_id, more) => Boolean(Object.assign(facts, more)),
    uses: async () => (facts.file ? [facts.file.base] : []),
    unpack: nobody,
    jobs: async () => new Map(),
  };
  const oops: unknown[] = [];
  const runner = new JobRunner(
    {
      store,
      book,
      clock,
      box,
      bucket: bucket.memory,
      secret: 'only for tests',
      site: { fetch: () => Promise.reject(new Error('Nothing is fetched here')) },
      report: (err) => oops.push(err),
    },
    { ...LIMITS, pieceSeconds },
  );
  const ask: Ask = { kind: 'shrink', of: 'film', from: fileOf(film), goal };
  const over = (async () => {
    await runner.start({ id: 'job', film: 'small', who: 'someone', parent: null, ask });
    // The alarm, as the runtime rings it, until all of it is cleared up.
    while (!(await store.get<{ settled: boolean }>('job'))?.settled) {
      await clock.sleep(Math.max(0, (store.alarm ?? 0) - clock.now()));
      await runner.wake();
    }
    const note = notes.at(-1);
    if (oops.length || !note) throw oops[0];
    return { note, facts };
  })();
  return { runner, over };
}
