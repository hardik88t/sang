// Reads a film's file for the media tools. Every part of it is fetched once, a little ahead of where it's read, and kept
// for a while: the picture, the sound and the look inside all read the same bytes. A connection that goes silent is given
// up and asked again from where it stopped.

import { NoFile } from './no-file.ts';

const BLOCK = 256 * 1024;
/** Fetched in one go, and begun again when there are fewer than `SOON` ahead. */
const AT_ONCE = 8;
const SOON = 6;
/** Fetched at once where a reader jumps to: it will go on from there, and another request takes a while to be answered. */
const AT_FIRST = 4;
/** 32 MB. */
const KEPT = 128;
const SILENT_MS = 10_000;
const AGAIN_MS = [500, 1_500, 4_000, 8_000];
/** Kept this long after the last reader left: whoever looked inside is followed by whoever plays. */
const LINGER_MS = 10_000;

export interface Reading {
  size(): Promise<number>;
  read(start: number, end: number): Promise<Uint8Array>;
  /** This reader has what it wanted. */
  leave(): void;
}

interface Block {
  bytes: Promise<Uint8Array>;
  done(bytes: Uint8Array): void;
  failed(error: unknown): void;
  here: boolean;
}
type Get = (url: string, init: RequestInit) => Promise<Response>;

function openBlocks(url: string, get: Get) {
  const blocks = new Map<number, Block>(); // the one read last comes last
  const asking = new Set<AbortController>(); // requests under way
  let stopped = false;
  let size: number | null = null;
  let last = -2; // the block read last

  /**
   * Many sites don't let a page read which part of how much they sent. How long an answer is may always be read: so all
   * of the film is asked for, and nothing of it taken.
   */
  async function sizeAlone(): Promise<number> {
    const only = new AbortController();
    const res = await get(url, { headers: { Range: 'bytes=0-' }, signal: only.signal });
    only.abort();
    const all = Number(res.headers.get('Content-Length'));
    if (!all) throw new NoFile(200);
    return all;
  }

  /** One request, for blocks that lie side by side. Each is handed over as soon as it's whole. */
  async function load(from: number, to: number) {
    let next = from;
    let tries = 0;
    let rest: Uint8Array[] = []; // of the block that isn't whole yet
    let have = 0;
    const whole = (bytes: number) => {
      const all = new Uint8Array(bytes);
      let at = 0;
      for (const part of rest) {
        all.set(part, at);
        at += part.length;
      }
      return all;
    };
    const take = (chunk: Uint8Array) => {
      let left = chunk;
      while (left.length) {
        const full = Math.min(BLOCK, (size ?? Number.POSITIVE_INFINITY) - next * BLOCK);
        const part = left.subarray(0, full - have);
        rest.push(part);
        have += part.length;
        left = left.subarray(part.length);
        if (have < full) return;
        const block = blocks.get(next);
        if (block) {
          block.here = true;
          block.done(whole(full));
        }
        rest = [];
        have = 0;
        next += 1;
      }
    };
    const enough = () => next > to || (size !== null && next * BLOCK >= size);
    while (!enough()) {
      const asked = new AbortController();
      asking.add(asked);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const heard = () => {
        clearTimeout(timer);
        timer = setTimeout(() => asked.abort(), SILENT_MS);
      };
      try {
        if (stopped) throw new NoFile(); // while it waited to ask again
        heard();
        const start = next * BLOCK + have;
        const res = await get(url, {
          headers: { Range: `bytes=${start}-${(to + 1) * BLOCK - 1}` },
          signal: asked.signal,
        });
        if (res.status !== 206) {
          void res.body?.cancel();
          throw new NoFile(res.status);
        }
        size ??= Number(/\/(\d+)$/.exec(res.headers.get('Content-Range') ?? '')?.[1]) || (await sizeAlone());
        const body = res.body?.getReader();
        if (!body) throw new NoFile();
        let got = false;
        for (;;) {
          const { done, value } = await body.read();
          if (done) break;
          heard();
          if (!value.length) continue;
          got = true;
          tries = 0;
          take(value);
        }
        if (!got) throw new NoFile();
      } catch (error) {
        const wait = AGAIN_MS[tries++];
        const { status } = error instanceof NoFile ? error : new NoFile();
        const passing = status === 0 || status === 429 || status >= 500;
        if (!passing || stopped || wait === undefined) {
          for (let i = next; i <= to; i++) {
            const block = blocks.get(i);
            if (!block || block.here) continue;
            blocks.delete(i); // asked for again, if anyone wants it still
            block.failed(new NoFile(status));
          }
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, wait));
      } finally {
        clearTimeout(timer);
        asking.delete(asked);
      }
    }
  }

  function want(from: number, to: number) {
    let begin = -1;
    for (let i = from; i <= to + 1; i++) {
      const missing = i <= to && !blocks.has(i) && (size === null || i * BLOCK < size);
      if (missing) {
        const block = { here: false } as Block;
        block.bytes = new Promise((done, failed) => Object.assign(block, { done, failed }));
        block.bytes.catch(() => {}); // said to whoever waits for it
        blocks.set(i, block);
        if (begin < 0) begin = i;
      } else if (begin >= 0) {
        void load(begin, i - 1);
        begin = -1;
      }
    }
  }

  function tidy() {
    for (const [i, block] of blocks) {
      if (blocks.size <= KEPT) return;
      if (block.here) blocks.delete(i);
    }
  }

  return {
    async size() {
      if (size === null) {
        want(0, 0);
        await blocks.get(0)?.bytes;
      }
      return size ?? 0;
    },
    async read(start: number, end: number): Promise<Uint8Array> {
      const from = Math.floor(start / BLOCK);
      const to = Math.floor((end - 1) / BLOCK);
      const goesOn = from - last <= 1 && from >= last; // read one after the other: more will be wanted
      last = to;
      want(from, goesOn ? to : Math.max(to, from + AT_FIRST - 1));
      if (goesOn)
        for (let i = to + 1; i <= to + SOON; i++)
          if (!blocks.has(i)) {
            want(i, i + AT_ONCE - 1);
            break;
          }
      const all = new Uint8Array(end - start);
      const parts = Array.from({ length: to - from + 1 }, (_, n) => {
        const block = blocks.get(from + n);
        if (block?.here) {
          blocks.delete(from + n);
          blocks.set(from + n, block);
        }
        return block?.bytes;
      });
      for (const [n, part] of parts.entries()) {
        const bytes = await part;
        if (!bytes) continue;
        const at = (from + n) * BLOCK;
        const [a, b] = [Math.max(start, at), Math.min(end, at + bytes.length)];
        if (b > a) all.set(bytes.subarray(a - at, b - at), a - start);
      }
      tidy();
      return all;
    },
    stop() {
      stopped = true;
      for (const one of asking) one.abort();
    },
  };
}

const open = new Map<
  string,
  { file: ReturnType<typeof openBlocks>; readers: number; close?: ReturnType<typeof setTimeout> }
>();

/** The file at this address. Whoever reads it at the same time, or right after, reads the same bytes. */
export function readFile(url: string, get: Get = (to, init) => fetch(to, init)): Reading {
  const known = open.get(url) ?? { file: openBlocks(url, get), readers: 0 };
  open.set(url, known);
  clearTimeout(known.close);
  known.readers += 1;
  let left = false;
  return {
    size: known.file.size,
    read: known.file.read,
    leave() {
      if (left) return;
      left = true;
      known.readers -= 1;
      if (known.readers) return;
      known.close = setTimeout(() => {
        if (open.get(url) === known) open.delete(url);
        known.file.stop();
      }, LINGER_MS);
    },
  };
}
