// Running ffmpeg and ffprobe.
import { spawn } from 'node:child_process';
import type { TaskStatus } from '@sang/film-jobs/converter';
import type { Watcher } from './work.ts';

type Code = NonNullable<Extract<TaskStatus, { state: 'failed' }>['code']>;

/** It won't work however often it's tried. */
export class Hopeless extends Error {
  readonly code: Code;
  constructor(code: Code) {
    super(code);
    this.name = 'Hopeless';
    this.code = code;
  }
}

/** A fixed row of arguments, which is easier to read as one line. */
export const words = (line: string): string[] => line.split(' ');

/** Only from this machine. What a film says it wants opened isn't. */
export const FROM_HERE = words('-protocol_whitelist http,tcp');
/** A list of files on this machine to be read one after another. */
export const FROM_LIST = words('-f concat -safe 0 -protocol_whitelist file,http,tcp');

function begin(command: string, args: string[], signal: AbortSignal, hear: (text: string) => void) {
  const program = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let complaints = '';
  program.stdout.setEncoding('utf8').on('data', hear);
  program.stderr.setEncoding('utf8').on('data', (text: string) => {
    complaints = (complaints + text).slice(-4000);
  });
  // Not `spawn`'s own `signal`: that says it's over before the program is gone and its files are closed.
  const kill = () => {
    program.kill('SIGKILL');
  };
  signal.addEventListener('abort', kill);
  if (signal.aborted) kill();
  let code: number | null = null;
  const over = new Promise<number>((resolve) => {
    const end = (as: number) => {
      signal.removeEventListener('abort', kill);
      code ??= as;
      resolve(code);
    };
    program.on('error', (err) => {
      complaints ||= err.message;
      end(-1);
    });
    program.on('close', (as) => {
      end(as ?? -1);
    });
  });
  return {
    program,
    kill,
    over,
    code: () => code,
    why: () => complaints.trim().split('\n').pop()?.slice(0, 300) || `${command} stopped (${code})`,
  };
}

/** Runs something short, and gives what it said. */
export async function run(command: string, args: string[], signal: AbortSignal): Promise<string> {
  let said = '';
  const running = begin(command, args, signal, (text) => {
    said += text;
  });
  const code = await running.over;
  signal.throwIfAborted();
  if (code !== 0) throw new Error(running.why());
  return said;
}

export interface Running {
  /** Resolves with its exit code, once it's gone. Never rejects. */
  over: Promise<number>;
  /** Its exit code, or null while it runs. */
  code(): number | null;
  /** Resolves when it next says how far it is, or is over. */
  news(): Promise<void>;
  /** What it said was wrong. */
  why(): string;
  pause(): void;
  goOn(): void;
  kill(): void;
}

/**
 * Runs ffmpeg for as long as it takes. `length` is how many seconds what it makes will be, if that's known.
 * It gives way (`nice`) to this server, which has to answer while every core is busy with a film.
 *
 * How far it is goes by the track that's least far, so it knows nothing (N/A) while captions have no line yet, and
 * lags behind them later. `fps` is how many pictures a second has, for a film that comes with captions.
 */
export function ffmpeg(
  args: string[],
  { signal, moved, at }: Watcher,
  length: number | null = null,
  fps = Number.POSITIVE_INFINITY,
): Running {
  let heard = '';
  let farthest = 0;
  let news = Promise.withResolvers<void>();
  const running = begin(
    'nice',
    [...words('-n 10 ffmpeg -nostdin -hide_banner -loglevel error -y -progress pipe:1 -stats_period 0.1'), ...args],
    signal,
    (text) => {
      // It tells in reports of several lines, and each ends with this one.
      const reports = (heard + text).split(/^progress=.*\n/m);
      heard = reports.pop() ?? '';
      const last = reports.pop();
      if (last === undefined) return;
      const count = (name: string) => Number(new RegExp(`^${name}=(\\d+)`, 'm').exec(last)?.[1] ?? 0);
      const seconds = Math.max(count('out_time_us') / 1e6, count('frame') / fps);
      // It goes on telling when it gets nowhere, so that it speaks doesn't mean that it moves.
      const far = count('frame') + count('total_size') + seconds;
      if (far > farthest) {
        farthest = far;
        moved();
        at(seconds, length);
      }
      news.resolve();
      news = Promise.withResolvers();
    },
  );
  const { program, kill, over, code, why } = running;
  void over.then(() => {
    news.resolve();
  });
  return {
    over,
    code,
    why,
    kill,
    news: () => (code() === null ? news.promise : Promise.resolve()),
    pause: () => {
      program.kill('SIGSTOP');
    },
    goOn: () => {
      program.kill('SIGCONT');
    },
  };
}
