// The converter as the image starts it: a program of its own, which can die at any moment.
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Box } from '@sang/film-jobs';
import type { Task } from '@sang/film-jobs/converter';
import type { Settings } from '../src/work.ts';

const TOP = path.join(import.meta.dirname, '../../..');

export interface Container extends Box {
  /** Every task it was given, and how often it had to be started. */
  asked: Task[];
  starts: number;
  /** Hears every answer about a task that's still going. */
  onRunning: (task: Task, moved: number) => void;
  /** Told to stop, as when a new version goes live. Resolves with its exit code. */
  stop(): Promise<number | null>;
  /** All of it stops at once, ffmpeg too, as when the machine it's on goes away. */
  die(): Promise<void>;
}

/** `top` is the folder that everything is in, as `/app` in the image. */
export function container({ bucket, dir, disk }: Settings, top = TOP): Container {
  let on: { program: ChildProcess; url: string } | null = null;
  const env = {
    PATH: process.env.PATH,
    PORT: '0',
    WORK_DIR: dir,
    DISK_MB: String(disk / 1024 / 1024),
    BUCKET_URL: bucket,
  };
  const me: Container = {
    asked: [],
    starts: 0,
    onRunning: () => {},
    async up() {
      if (on) return;
      me.starts++;
      // A group of its own, so that what it started can be stopped with it.
      const program = spawn(process.execPath, ['apps/converter/src/main.ts'], {
        env,
        cwd: top,
        detached: true,
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const died = once(program, 'close').then(() => {
        throw new Error('It stopped before it was ready');
      });
      const [line] = (await Promise.race([once(createInterface(program.stdout), 'line'), died])) as [string];
      died.catch(() => {}); // from here on that's its own business
      on = { program, url: `http://127.0.0.1:${/^Listening on (\d+)$/.exec(line)?.[1]}` };
    },
    async ask(path, init) {
      if (!on) throw new Error('The container isn’t running');
      if (init?.method === 'PUT' && init.body) me.asked.push(JSON.parse(init.body) as Task);
      const res = await fetch(`${on.url}${path}`, init);
      if (init?.method !== 'GET' || !res.ok) return res;
      const status = (await res.clone().json()) as { state: string; moved: number };
      const task = me.asked.at(-1);
      if (task && status.state === 'running') me.onRunning(task, status.moved);
      return res;
    },
    async stop() {
      if (!on) return null;
      const { program } = on;
      on = null;
      program.kill('SIGTERM');
      const [code] = (await once(program, 'close')) as [number | null];
      return code;
    },
    async down() {
      await me.die();
    },
    async die() {
      const pid = on?.program.pid;
      if (!on || !pid) return;
      const over = once(on.program, 'close');
      on = null;
      process.kill(-pid, 'SIGKILL');
      await over;
    },
  };
  return me;
}
