// The task this container is doing. One at a time: a new one ends the one before it.
import type { Task, TaskStatus } from '@sang/film-jobs/converter';
import { Hopeless } from './run.ts';
import { doTask } from './task.ts';
import type { Settings } from './work.ts';

/**
 * When a task is given up. Whoever asked for it looks after it too, and gives up sooner (`stuckMs` in film-jobs). This is
 * for when nobody asks any more, and for a film that keeps ffmpeg going for ever: a container costs money as long as it runs.
 */
export interface Deadlines {
  /** It got nowhere for this long. */
  stuckMs: number;
  /** It took this long in all, wherever it got. */
  mostMs: number;
}
const MINUTE = 60_000;
const STOPPED = new Error('It was stopped');
export const DEADLINES: Deadlines = { stuckMs: 10 * MINUTE, mostMs: 4 * 60 * MINUTE };

interface Doing {
  id: string;
  status(): TaskStatus;
  /** Resolves once nothing of it runs any more. */
  stop(): Promise<void>;
}

export class Tasks {
  private readonly settings: Settings;
  private readonly deadlines: Deadlines;
  private now: Doing | null = null;

  constructor(settings: Settings, deadlines = DEADLINES) {
    this.settings = settings;
    this.deadlines = deadlines;
  }

  /** Null for one it never heard of, or that was stopped. */
  status(id: string): TaskStatus | null {
    return this.now?.id === id ? this.now.status() : null;
  }

  /** The same id again changes nothing. */
  start(id: string, task: Task): void {
    if (this.now?.id === id) return;
    this.now = this.begin(id, task, this.now);
  }

  /** Stops this one, or whichever is on. */
  async stop(id = this.now?.id): Promise<void> {
    if (!this.now || this.now.id !== id) return;
    const { stop } = this.now;
    this.now = null;
    await stop();
  }

  private begin(id: string, task: Task, before: Doing | null): Doing {
    const { stuckMs, mostMs } = this.deadlines;
    const cut = new AbortController();
    const after = (ms: number, why: string) =>
      setTimeout(() => {
        cut.abort(new Error(`${why} ${Math.round(ms / MINUTE)} minutes`));
      }, ms);
    const stuck = after(stuckMs, 'It got nowhere for');
    const most = after(mostMs, 'It wasn’t done after');
    let steps = 0;
    let pct = 0;
    let end: TaskStatus | null = null;

    const work = async (): Promise<TaskStatus> => {
      try {
        await before?.stop();
        const made = await doTask(task, this.settings, {
          signal: cut.signal,
          moved: () => {
            steps++;
            if (!end) stuck.refresh(); // something may still arrive when it's over
          },
          at: (seconds, of) => {
            if (of) pct = Math.min(99, Math.max(pct, Math.floor((seconds / of) * 100)));
          },
        });
        return { state: 'done', made };
      } catch (thrown) {
        // What a stopped task complains of is only that it was stopped.
        const err: unknown = cut.signal.aborted ? cut.signal.reason : thrown;
        if (err !== STOPPED) console.error(`${task.do} failed:`, err);
        return {
          state: 'failed',
          error: err instanceof Error ? err.message : String(err),
          ...(err instanceof Hopeless ? { code: err.code } : {}),
        };
      }
    };
    const over = work().then((status) => {
      clearTimeout(stuck);
      clearTimeout(most);
      end = status;
    });
    return {
      id,
      status: () => end ?? { state: 'running', pct, moved: steps },
      stop: async () => {
        cut.abort(STOPPED);
        await over;
      },
    };
  }
}
