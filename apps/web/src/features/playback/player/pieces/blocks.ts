// Reads a film's file for the media tools. Every part of it is fetched once, a little ahead of where it's read, and kept
// for a while: the picture, the sound and the look inside all read the same bytes. A connection that goes silent is given
// up and asked again from where it stopped.

import { NoFile } from './no-file.ts';

const BLOCK = 256 * 1024;
/** Fetched in one go: whoever reads somewhere mostly reads on from there. */
const AT_ONCE = 8;
/** So much is kept coming ahead of whoever reads on. */
const SOON = 6;
/** What's ahead is asked for when no more than this is still to come. Sooner, the two would share a slow line, and what
    is needed first would come late. */
const LEFT = 2;
/** 32 MB. */
const KEPT = 128;
const SILENT_MS = 10_000;
const AGAIN_MS = [500, 1_500, 4_000, 8_000];
/** Kept this long after the last reader left: whoever looked inside is followed by whoever plays. */
const LINGER_MS = 10_000;

export interface Reading {
  size(): Promise<number>;
  read(start: number, end: number): Promise<Uint8Array>;
  /** The player went to another place: what this reader still waits for fails, and isn't fetched any more. */
  elsewhere(): void;
  /** This reader has what it wanted. */
  leave(): void;
}

interface Block {
  bytes: Promise<Uint8Array>;
  done(bytes: Uint8Array): void;
  failed(error: unknown): void;
  here: boolean;
}
/** One request, for blocks that lie side by side. */
interface Load {
  /** The block it brings now. */
  next: number;
  to: number;
  asked: AbortController | null;
  /** Nobody wants it any more. */
  over: boolean;
}
interface Reader {
  /** The block it read last. */
  last: number;
  /** It reads one after the other, and has come this far. */
  on: number | null;
}
interface Wait {
  /** null: every reader needs it, wherever they go. */
  reader: Reader | null;
  from: number;
  to: number;
  stop?(error: unknown): void;
}
type Get = (url: string, init: RequestInit) => Promise<Response>;

/** A site that lets only a player in sounds just like a broken line. But an answer nobody may read still comes. */
const isThere = (url: string, get: Get): Promise<boolean> =>
  get(url, { method: 'HEAD', mode: 'no-cors', signal: AbortSignal.timeout(SILENT_MS) }).then(
    ({ type }) => type === 'opaque',
    () => false,
  );

function openBlocks(url: string, get: Get) {
  const blocks = new Map<number, Block>(); // the one read last comes last
  const loads = new Set<Load>();
  const waits = new Set<Wait>();
  const readers = new Set<Reader>();
  let stopped = false;
  let answered = false; // so a page may read here
  let size: number | null = null;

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

  /** Each block is handed over as soon as it's whole. */
  async function fetchAll(load: Load) {
    let tries = 0;
    let there = false; // the site, though it let nothing be read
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
        const full = Math.min(BLOCK, (size ?? Number.POSITIVE_INFINITY) - load.next * BLOCK);
        const part = left.subarray(0, full - have);
        rest.push(part);
        have += part.length;
        left = left.subarray(part.length);
        if (have < full) return;
        const block = blocks.get(load.next);
        if (block) {
          block.here = true;
          block.done(whole(full));
        }
        rest = [];
        have = 0;
        load.next += 1;
        for (const reader of readers) goOn(reader);
      }
    };
    const enough = () => load.over || load.next > load.to || (size !== null && load.next * BLOCK >= size);
    while (!enough()) {
      const asked = new AbortController();
      load.asked = asked;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const heard = () => {
        clearTimeout(timer);
        timer = setTimeout(() => asked.abort(), SILENT_MS);
      };
      try {
        if (stopped) throw new NoFile(); // while it waited to ask again
        heard();
        const start = load.next * BLOCK + have;
        const res = await get(url, {
          headers: { Range: `bytes=${start}-${(load.to + 1) * BLOCK - 1}` },
          signal: asked.signal,
        });
        answered = true;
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
          if (done || load.over) break;
          heard();
          if (!value.length) continue;
          got = true;
          tries = 0;
          take(value);
        }
        if (!got) throw new NoFile();
      } catch (error) {
        if (load.over) return;
        const wait = AGAIN_MS[tries++];
        const { status } = error instanceof NoFile ? error : new NoFile();
        const unheard = status === 0 && !answered;
        const shut = unheard && there;
        if (unheard && !shut) there = await isThere(url, get);
        if (load.over) return;
        const passing = !shut && (status === 0 || status === 429 || status >= 500);
        if (!passing || stopped || wait === undefined) {
          drop(load, new NoFile(status));
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, wait));
      } finally {
        clearTimeout(timer);
        load.asked = null;
      }
    }
  }

  /** What it hasn't brought is asked for again, if anyone wants it still. */
  function drop(load: Load, error: NoFile) {
    for (let i = load.next; i <= load.to; i++) {
      const block = blocks.get(i);
      if (!block || block.here) continue;
      blocks.delete(i);
      block.failed(error);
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
        const load: Load = { next: begin, to: i - 1, asked: null, over: false };
        loads.add(load);
        void fetchAll(load).finally(() => loads.delete(load));
        begin = -1;
      }
    }
  }

  function goOn({ on }: Reader) {
    if (on === null) return;
    for (const load of loads) if (load.to - load.next >= LEFT) return;
    for (let i = on + 1; i <= on + SOON; i++)
      if (!blocks.has(i)) {
        want(i, i + AT_ONCE - 1);
        return;
      }
  }

  function tidy() {
    for (const [i, block] of blocks) {
      if (blocks.size <= KEPT) return;
      if (block.here) blocks.delete(i);
    }
  }

  async function gather(start: number, end: number): Promise<Uint8Array> {
    const from = Math.floor(start / BLOCK);
    const to = Math.floor((end - 1) / BLOCK);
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
  }

  return {
    readers,
    async size() {
      if (size === null) {
        const wait: Wait = { reader: null, from: 0, to: 0 };
        waits.add(wait);
        want(0, 0);
        try {
          await blocks.get(0)?.bytes;
        } finally {
          waits.delete(wait);
        }
      }
      return size ?? 0;
    },
    read(reader: Reader, start: number, end: number): Promise<Uint8Array> {
      const from = Math.floor(start / BLOCK);
      const to = Math.floor((end - 1) / BLOCK);
      const goesOn = from - reader.last <= 1 && from >= reader.last;
      reader.last = to;
      // The sound may begin a little further on than the picture, in what is asked for already.
      want(from, goesOn || blocks.has(from) ? to : Math.max(to, from + AT_ONCE - 1));
      if (goesOn) {
        reader.on = to;
        goOn(reader);
      }
      return new Promise((resolve, reject) => {
        const wait: Wait = { reader, from, to, stop: reject };
        waits.add(wait);
        gather(start, end)
          .then(resolve, reject)
          .finally(() => waits.delete(wait));
      });
    },
    elsewhere(reader: Reader) {
      Object.assign(reader, NOWHERE);
      for (const wait of waits)
        if (wait.reader === reader) {
          waits.delete(wait);
          wait.stop?.(new NoFile());
        }
      for (const load of loads) {
        if ([...waits].some(({ from, to }) => from <= load.to && to >= load.next)) continue;
        load.over = true;
        loads.delete(load);
        load.asked?.abort();
        drop(load, new NoFile());
      }
    },
    stop() {
      stopped = true;
      for (const { asked } of loads) asked?.abort();
    },
  };
}
const NOWHERE: Reader = { last: -2, on: null };

const open = new Map<string, { file: ReturnType<typeof openBlocks>; close?: ReturnType<typeof setTimeout> }>();

/** The file at this address. Whoever reads it at the same time, or right after, reads the same bytes. */
export function readFile(url: string, get: Get = (to, init) => fetch(to, init)): Reading {
  const known = open.get(url) ?? { file: openBlocks(url, get) };
  open.set(url, known);
  clearTimeout(known.close);
  const { file } = known;
  const me = { ...NOWHERE };
  file.readers.add(me);
  return {
    size: file.size,
    read: (start, end) => file.read(me, start, end),
    elsewhere: () => file.elsewhere(me),
    leave() {
      if (!file.readers.delete(me) || file.readers.size) return;
      known.close = setTimeout(() => {
        if (open.get(url) === known) open.delete(url);
        file.stop();
      }, LINGER_MS);
    },
  };
}
