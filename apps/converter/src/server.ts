// What this container is asked over HTTP: packages/film-jobs/src/converter-contract.ts.
import http from 'node:http';
import { readTask } from './asked.ts';
import type { Tasks } from './tasks.ts';

const MOST_ASKED = 4 * 1024 * 1024; // a stream's list of files can be long

export function serve(tasks: Tasks): http.Server {
  return http.createServer((req, res) => {
    answer(tasks, req)
      .catch((err: unknown): Answer => {
        console.error(err);
        return [500, { error: 'Something went wrong' }];
      })
      .then(([status, body]) => {
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      });
  });
}

type Answer = [status: number, body: object];

async function answer(tasks: Tasks, req: http.IncomingMessage): Promise<Answer> {
  if (req.url === '/health') return [200, { ok: true }];
  const id = /^\/tasks\/([\w-]{1,80})$/.exec(req.url ?? '')?.[1];
  if (!id) return [404, { error: 'Not found' }];
  switch (req.method) {
    case 'GET': {
      const status = tasks.status(id);
      return status ? [200, status] : [404, { error: 'Not found' }];
    }
    case 'DELETE':
      await tasks.stop(id);
      return [200, { ok: true }];
    case 'PUT': {
      const body = await bodyOf(req);
      if (body === null) return [413, { error: 'Too long' }];
      const task = readTask(body);
      if (!task) return [400, { error: 'That’s no task this converter knows' }];
      tasks.start(id, task);
      return [200, { ok: true }];
    }
    default:
      return [405, { error: 'Not that way' }];
  }
}

/** Null when it's too long. It's read to its end all the same, or whoever sends it wouldn't hear the answer. */
async function bodyOf(req: http.IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size <= MOST_ASKED) parts.push(part);
  }
  return size > MOST_ASKED ? null : Buffer.concat(parts).toString();
}
