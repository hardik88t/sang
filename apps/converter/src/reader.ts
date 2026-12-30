// ffmpeg reads films from here, over plain HTTP on this machine. It would give up
// for good when a connection of hours drops; here every object of a film is asked
// for by itself, as often as it takes, and the next one while it reads this one.
// A film that is one object of gigabytes is read the same way, in parts of 8 MB.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { countOf, evenly, type File, type Input, keyOf, slices } from '@sang/film-jobs/converter';
import type { Bucket } from './bucket.ts';

const KEEP = 10; // objects in memory: ffmpeg goes back and forth between a film's start, end and middle

export class Reader {
  /** Why something couldn't be read: ffmpeg only says that it stopped. */
  failed: Error | null = null;
  private readonly bucket: Bucket;
  private readonly inputs: Input[] = [];
  private readonly kept = new Map<string, Promise<Buffer>>();
  private readonly server = http.createServer((req, res) => {
    void this.answer(req, res);
  });

  constructor(bucket: Bucket) {
    this.bucket = bucket;
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', resolve);
    });
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
    this.kept.clear();
  }

  /** The address ffmpeg can read this at. */
  open(input: Input): string {
    let n = this.inputs.indexOf(input);
    if (n < 0) n = this.inputs.push(input) - 1;
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/${n}`;
  }

  /** Object `n` of a file, or part `n` of one that is a single object. */
  private object(file: File, n: number, isOne = false): Promise<Buffer> {
    const key = keyOf(file.base, n);
    let got = this.kept.get(key);
    if (got)
      this.kept.delete(key); // and in again at the end, since the first one goes first
    else {
      const start = n ? file.head + (n - 1) * file.chunk : 0;
      const size = Math.min(file.size - start, n ? file.chunk : file.head);
      got = isOne ? this.bucket.get(file.base, size, start) : this.bucket.get(key, size);
      got.catch(() => {
        this.kept.delete(key);
      });
    }
    this.kept.set(key, got);
    for (const oldest of this.kept.keys()) {
      if (this.kept.size <= KEEP) break;
      this.kept.delete(oldest);
    }
    return got;
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const input = this.inputs[Number(req.url?.slice(1))];
    if (!input) {
      res.writeHead(404).end();
      return;
    }
    const [, first, end] = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '') ?? [];
    const from = Number(first ?? 0);
    const to = end ? Math.min(Number(end), input.size - 1) : input.size - 1;
    if (from > to) {
      res.writeHead(416, { 'Content-Range': `bytes */${input.size}` }).end();
      return;
    }
    const span = input.spans.find((s) => from >= s.at && from < s.at + s.size);
    // A film whose link stopped partway has a hole in it: ffmpeg ends there.
    if (!span) {
      res.writeHead(410).end();
      return;
    }
    res.writeHead(first ? 206 : 200, {
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Length': to - from + 1,
      ...(first ? { 'Content-Range': `bytes ${from}-${to}/${input.size}` } : {}),
    });
    const last = Math.min(to, span.at + span.size - 1);
    if ((await this.pour(res, span, from - span.at, last - span.at)) && last === to) res.end();
    else res.destroy();
  }

  /** Writes bytes `from` to `to` of a file. False when ffmpeg went elsewhere meanwhile, or they couldn't be read. */
  private async pour(res: http.ServerResponse, whole: File, from: number, to: number): Promise<boolean> {
    const closed = new Promise<void>((resolve) => {
      res.once('close', resolve);
    });
    const file = whole.one ? evenly(whole.base, whole.size) : whole;
    const parts = slices(file, from, to);
    let n = from < file.head ? 0 : 1 + Math.floor((from - file.head) / file.chunk);
    try {
      for (const part of parts) {
        const bytes = await this.object(file, n++, whole.one);
        if (res.destroyed) return false;
        if (part !== parts.at(-1) && n < countOf(file)) this.object(file, n, whole.one).catch(() => {});
        if (!res.write(bytes.subarray(part.offset, part.offset + part.length))) {
          const drained = new Promise<void>((resolve) => {
            res.once('drain', resolve);
          });
          await Promise.race([closed, drained]);
        }
        if (res.destroyed) return false;
      }
      return true;
    } catch (err) {
      if (!res.destroyed) this.failed ??= err as Error;
      return false;
    }
  }
}
