// Stand-ins for what film work runs on: a bucket as strict as R2, a job's own
// storage with its alarm, and a site that can cut out, crawl or say no.

import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { type File, slices } from '../src/file.ts';
import type { Bucket, Clock, Store } from '../src/ports.ts';
import { sure } from '../src/sure.ts';

export const bytesOf = (size: number, seed = 1): Uint8Array => {
  const out = new Uint8Array(size);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < size; i++) {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0;
    out[i] = x >>> 16;
  }
  return out;
};
const START = Date.UTC(2027, 0, 1);
const BEGAN = performance.now();
export const sum = (bytes: Uint8Array) => createHash('sha1').update(bytes).digest('hex');

export interface MemoryBucket extends Bucket {
  files: Map<string, Uint8Array>;
  /** The next this many calls throw, as R2 does now and then. */
  failing: number;
  /** What rows of objects are here, by the part of their key before the number. */
  rows(): string[];
  /** A row of objects as one file. */
  whole(file: File): Uint8Array;
}

export function memoryBucket(): MemoryBucket {
  const files = new Map<string, Uint8Array>();
  const shaky = () => {
    if (bucket.failing > 0) {
      bucket.failing--;
      throw new Error('put: We encountered an internal error. Please try again. (10001)');
    }
  };
  const bucket: MemoryBucket = {
    files,
    failing: 0,
    async get(key, { range } = {}) {
      const file = files.get(key);
      if (!file) return null;
      const some = range ? file.slice(range.offset, range.offset + range.length) : file.slice();
      return {
        size: file.length,
        body: new Response(some).body as ReadableStream<Uint8Array>,
        arrayBuffer: async () => some.buffer as ArrayBuffer,
      };
    },
    async put(key, bytes) {
      shaky();
      files.set(key, new Uint8Array(bytes as ArrayBuffer).slice());
    },
    async delete(keys) {
      if (keys.length > 1000) throw new Error('delete: Too many keys');
      for (const k of keys) files.delete(k);
    },
    async list({ prefix, cursor }) {
      const all = [...files.keys()].filter((k) => k.startsWith(prefix) && (!cursor || k > cursor)).sort();
      const some = all.slice(0, 1000);
      const truncated = all.length > some.length;
      return {
        objects: some.map((key) => ({ key, size: sure(files.get(key)).length })),
        truncated,
        ...(truncated ? { cursor: sure(some.at(-1)) } : {}),
      };
    },
    rows: () => [...new Set([...files.keys()].map((k) => k.replace(/\/\d{5}$/, '')))].sort(),
    whole(file) {
      const out = new Uint8Array(file.size);
      let at = 0;
      for (const s of slices(file, 0, file.size - 1)) {
        const object = files.get(s.key);
        if (!object || object.length < s.offset + s.length) throw new Error(`${s.key} isn’t there, or is short`);
        out.set(object.subarray(s.offset, s.offset + s.length), at);
        at += s.length;
      }
      return out;
    },
  };
  return bucket;
}

/** What outlives a restart. `alarm` is when it wants waking. */
export interface MemoryStore extends Store {
  alarm: number | null;
  kept: Map<string, string>;
}

export function memoryStore(): MemoryStore {
  const kept = new Map<string, string>();
  const store: MemoryStore = {
    alarm: null,
    kept,
    get: async <T>(key: string) => {
      const v = kept.get(key);
      return v === undefined ? undefined : (JSON.parse(v) as T);
    },
    put: async (key, value) => {
      kept.set(key, JSON.stringify(value));
    },
    delete: async (keys) => {
      for (const k of keys) kept.delete(k);
    },
    list: async <T>({ prefix }: { prefix: string }) =>
      new Map(
        [...kept]
          .filter(([k]) => k.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, v]) => [k, JSON.parse(v) as T]),
      ),
    deleteAll: async () => {
      kept.clear();
    },
    setAlarm: async (at) => {
      store.alarm = at;
    },
    deleteAlarm: async () => {
      store.alarm = null;
    },
  };
  return store;
}

/** Real time, but that many times faster. */
export const hurried = (times = 1000): Clock => ({
  now: () => Math.floor(START + (performance.now() - BEGAN) * times),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const over = () => {
        clearTimeout(t);
        signal?.removeEventListener('abort', over);
        resolve();
      };
      const t = setTimeout(over, ms / times);
      signal?.addEventListener('abort', over);
    }),
});

// ---------- A site with films ----------

export interface Asked {
  path: string;
  from: number;
  to: number | null;
}
export interface Film {
  bytes: Uint8Array;
  type?: string;
  /** It sends the whole file, whatever is asked. */
  noRanges?: boolean;
  /** It doesn't say how long the whole file is. */
  noLength?: boolean;
  /**
   * Decides what happens to a request: a status to answer, how many bytes to send before cutting out, or how fast.
   * `whole`: it says that it sends parts, and sends the whole file this time.
   */
  behave?: (
    asked: Asked,
    count: number,
  ) => { status?: number; cutAfter?: number; bytesPerMs?: number; silentAfter?: number; whole?: boolean } | undefined;
}

export interface FilmSite {
  url(path: string): string;
  films: Map<string, Film>;
  asked: Asked[];
  /** Requests being answered right now, and the most there ever were. */
  busiest: number;
  reset(): void;
  stop(): Promise<void>;
}

export async function filmSite(): Promise<FilmSite> {
  const films = new Map<string, Film>();
  const asked: Asked[] = [];
  const count = new Map<string, number>();
  let now = 0;
  let round = 0;
  const server = http.createServer(async (req, res) => {
    res.setMaxListeners(50);
    const [, asker, path = ''] =
      /^\/(\d+)(\/.*)$/.exec(decodeURIComponent(new URL(sure(req.url), 'http://x').pathname)) ?? [];
    // Called off by the test before this one, and only here now: it isn't this test's.
    if (Number(asker) !== round) {
      res.destroy();
      return;
    }
    const film = films.get(path);
    if (!film) {
      res.writeHead(404).end();
      return;
    }
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const from = m ? Number(m[1]) : 0;
    const to = m?.[2] ? Number(m[2]) : null;
    asked.push({ path, from, to });
    count.set(path, (count.get(path) ?? 0) + 1);
    site.busiest = Math.max(site.busiest, ++now);
    const mine = round;
    res.on('close', () => {
      if (mine === round) now--;
    });
    const how = film.behave?.({ path, from, to }, sure(count.get(path))) ?? {};
    if (how.status) {
      res.writeHead(how.status).end('no');
      return;
    }
    const size = film.bytes.length;
    const ranged = m && !film.noRanges && !how.whole;
    const start = ranged ? from : 0;
    const end = ranged && to !== null ? Math.min(to, size - 1) : size - 1;
    if (start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    res.writeHead(ranged ? 206 : 200, {
      'Content-Type': film.type ?? 'video/mp4',
      ...(film.noLength ? {} : { 'Content-Length': end - start + 1 }),
      ...(ranged ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
      ...(how.whole ? { 'Accept-Ranges': 'bytes' } : {}),
    });
    const PIECE = 64 * 1024;
    let sent = 0;
    for (let at = start; at <= end; at += PIECE) {
      if (res.destroyed) return;
      if (how.cutAfter !== undefined && sent >= how.cutAfter) {
        res.destroy();
        return;
      }
      if (how.silentAfter !== undefined && sent >= how.silentAfter) return;
      const piece = film.bytes.subarray(at, Math.min(end + 1, at + PIECE));
      sent += piece.length;
      if (!res.write(piece))
        await new Promise((r) => {
          res.once('drain', r);
          res.once('close', r);
        });
      if (how.bytesPerMs)
        await new Promise((r) => {
          setTimeout(r, piece.length / sure(how.bytesPerMs));
        });
    }
    res.end();
  });
  await new Promise<void>((r) => {
    server.listen(0, '127.0.0.1', r);
  });
  const { port } = server.address() as AddressInfo;
  const site: FilmSite = {
    films,
    asked,
    busiest: 0,
    reset: () => {
      round++;
      now = 0;
      films.clear();
      asked.length = 0;
      count.clear();
      site.busiest = 0;
    },
    url: (path) => `http://127.0.0.1:${port}/${round}${path}`,
    stop: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
  return site;
}

export async function until(what: () => boolean | Promise<boolean>, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await what())) {
    if (Date.now() > end) throw new Error(`Waited ${ms} ms for: ${what}`);
    await new Promise((r) => {
      setTimeout(r, 5);
    });
  }
}
