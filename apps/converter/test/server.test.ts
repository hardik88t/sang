import { execFile } from 'node:child_process';
import { once } from 'node:events';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import type { Input, Task, TaskStatus } from '@sang/film-jobs/converter';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { words } from '../src/run.ts';
import { serve } from '../src/server.ts';
import { DEADLINES, Tasks } from '../src/tasks.ts';
import { container } from './container.ts';
import { type Lab, lab, picture, TONE, X264 } from './kit.ts';

const MINUTE = 60_000;

let on: Lab;
let film: Input;
let tasks: Tasks;
let server: http.Server;

beforeAll(async () => {
  on = await lab();
  film = await on.film('film.mkv', [...picture('1280x720'), ...TONE, ...words('-t 20'), ...X264, '-c:a', 'aac']);
});
afterAll(() => on.stop());

const listen = async (deadlines = DEADLINES) => {
  tasks = new Tasks(on.settings, deadlines);
  server = serve(tasks);
  await once(server.listen(0, '127.0.0.1'), 'listening');
};
beforeEach(() => listen());
afterEach(async () => {
  vi.useRealTimers();
  on.bucket.before = () => {};
  await tasks.stop();
  server.close();
  expect(await programs()).toEqual([]);
  expect(await on.left()).toEqual([]);
});

/** The ffmpegs this process still has running. */
const programs = () =>
  promisify(execFile)('pgrep', ['-P', String(process.pid), 'ff']).then(
    ({ stdout }) => stdout.trim().split('\n'),
    () => [], // it found none
  );

/** Once there's an ffmpeg at work. */
const working = () => vi.waitFor(async () => expect(await programs()).toHaveLength(1), { timeout: 30_000 });

const call = async (method: string, path: string, body?: string) => {
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, ...(body === undefined ? {} : { body }) });
  return { status: res.status, body: (await res.json()) as TaskStatus & { error?: string } };
};
const start = async (id: string, task: Task) => (await call('PUT', `/tasks/${id}`, JSON.stringify(task))).status;
const status = async (id: string) => (await call('GET', `/tasks/${id}`)).body;
const over = (id: string) =>
  vi.waitFor(
    async () => {
      const now = await status(id);
      expect(now.state).not.toBe('running');
      return now;
    },
    { timeout: 30_000, interval: 20 },
  );
/** Once it got further than it was. */
const moves = async (id: string) => {
  const was = await status(id);
  await vi.waitFor(
    async () => {
      const now = await status(id);
      expect(now.state === 'running' && was.state === 'running' && now.moved > was.moved).toBe(true);
    },
    { timeout: 30_000, interval: 20 },
  );
};

const look = (): Task => ({ do: 'look', in: film });
/** Takes this machine a good while. */
const long = (): Task => ({
  do: 'piece',
  in: film,
  out: 'films/long',
  from: 0,
  to: null,
  goal: { height: 1080, everywhere: false, most: 8e9 },
  rate: 4000,
});

describe('a task', () => {
  it('is started, tells how far it is, and in the end what was made', async () => {
    expect(await start('a', look())).toBe(200);
    expect(await over('a')).toMatchObject({ state: 'done', made: { look: { picture: { height: 720 } } } });
    // Whoever asked may come back for it.
    expect((await status('a')).state).toBe('done');
  });

  it('that’s started twice is done once', async () => {
    let read = 0;
    on.bucket.before = () => {
      read++;
    };
    expect(await start('a', look())).toBe(200);
    await over('a');
    const before = read;
    expect(await start('a', look())).toBe(200);
    expect((await status('a')).state).toBe('done');
    expect(read).toBe(before);
  });

  it('it never heard of isn’t found', async () => {
    expect((await call('GET', '/tasks/other')).status).toBe(404);
    expect((await call('GET', '/other')).status).toBe(404);
    expect((await call('DELETE', '/tasks/other')).status).toBe(200);
    expect((await call('GET', '/health')).status).toBe(200);
  });

  it('ends the one before it', async () => {
    await start('a', long());
    await working();
    await start('b', look());
    expect((await call('GET', '/tasks/a')).status).toBe(404);
    expect((await over('b')).state).toBe('done');
    expect(await programs()).toEqual([]);
  });

  it('is stopped, and nothing of it is left', async () => {
    await start('a', long());
    await working();
    expect((await call('DELETE', '/tasks/a')).status).toBe(200);
    expect(await programs()).toEqual([]);
    expect(await on.left()).toEqual([]);
    expect((await call('GET', '/tasks/a')).status).toBe(404);
  });

  it('it can’t read is refused', async () => {
    const put = (body: string) => call('PUT', '/tasks/a', body).then((r) => r.status);
    expect(await put('not JSON')).toBe(400);
    expect(await put('null')).toBe(400);
    expect(await put(JSON.stringify({ do: 'toString' }))).toBe(400);
    expect(await put(JSON.stringify({ do: 'look' }))).toBe(400);
    expect(await put(JSON.stringify({ ...long(), rate: 'fast' }))).toBe(400);
    expect(await put(JSON.stringify({ ...look(), more: 'x'.repeat(5 << 20) }))).toBe(413);
    expect((await call('POST', '/tasks/a')).status).toBe(405);
    expect((await call('GET', '/tasks/a')).status).toBe(404);
  });
});

describe('a task that takes too long', () => {
  // Only what this code waits for: ffmpeg and the network go on in real time.
  const pretendTime = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  it('is given up when it gets nowhere for ten minutes', async () => {
    pretendTime();
    on.bucket.before = () => new Promise(() => {});
    await start('a', long());
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1000);
    expect((await status('a')).state).toBe('running');
    await vi.advanceTimersByTimeAsync(1000);
    expect(await over('a')).toEqual({ state: 'failed', error: 'It got nowhere for 10 minutes' });
    expect(await programs()).toEqual([]);
    expect(await on.left()).toEqual([]);
  });

  it('is given up after a while, also when it gets somewhere all the time', async () => {
    await tasks.stop();
    server.close();
    pretendTime();
    await listen({ ...DEADLINES, mostMs: 15 * MINUTE });
    await start('a', long());
    await moves('a');
    await vi.advanceTimersByTimeAsync(9 * MINUTE);
    await moves('a');
    await working();
    await vi.advanceTimersByTimeAsync(6 * MINUTE);
    expect(await over('a')).toEqual({ state: 'failed', error: 'It wasn’t done after 15 minutes' });
    expect(await programs()).toEqual([]);
    expect(await on.left()).toEqual([]);
  });
});

it('stops ffmpeg and clears up when the container is told to stop', async () => {
  const box = container(on.settings);
  try {
    await box.up('small');
    await box.ask('/tasks/a', { method: 'PUT', body: JSON.stringify(long()) });
    let moved = 0;
    box.onRunning = (_, so) => {
      moved = so;
    };
    await vi.waitFor(
      async () => {
        await box.ask('/tasks/a', { method: 'GET' });
        expect(moved).toBeGreaterThan(0);
      },
      { timeout: 30_000, interval: 20 },
    );
    expect(await box.stop()).toBe(0);
    expect(await on.left()).toEqual([]);
  } finally {
    await box.down();
  }
});
