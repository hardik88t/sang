// A stream in pieces (HLS), saved piece by piece: they go into the bucket one after
// another, as files that carry on after a restart like any other (`stream`), and then
// the converter makes one MP4 of them (`mux`). It never reaches the stream's site.

import type { Copy } from './copy.ts';
import { Fail, messageOf, Trouble } from './failure.ts';
import { evenly, keyOf } from './file.ts';
import { bestOf, type Piece, piecesOf, type Run, undress, unlock } from './hls.ts';
import type { StreamWork } from './job.ts';
import { openLink } from './link.ts';
import { publish } from './make.ts';
import { sure } from './sure.ts';
import { Taker } from './taker.ts';
import { type Next, whole } from './work.ts';

const MB = 1024 * 1024;
const AHEAD = 4; // pieces fetched while one is written
// What a site may make us hold at once.
const MOST_LIST = 8 * MB;
const MOST_KEY = 1024;
const MOST_PIECE = 64 * MB;
const MOST_AHEAD = 48 * MB;
const PULL_SHARE = 80;
const TRIES = 5;

async function get(ctx: Copy, link: string, range: Piece['range'] = null) {
  const {
    ports: {
      site: { fetch, anywhere },
      clock,
    },
    signal,
  } = ctx;
  for (let tries = 1; ; tries++) {
    ctx.check();
    let why: string;
    try {
      const { res, url } = await openLink(fetch, link, {
        anywhere: anywhere ?? false,
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        ...(range ? { headers: { Range: `bytes=${range.from}-${range.from + range.size - 1}` } } : {}),
      });
      if (res.ok) return { res, url };
      res.body?.cancel().catch(() => {});
      why = `The stream answered ${res.status}`;
      if ([401, 403, 404, 410].includes(res.status) && tries >= 3) throw new Fail('stream_holes', why);
    } catch (err) {
      if (err instanceof Fail) throw err;
      ctx.check();
      why = messageOf(err);
    }
    if (tries >= TRIES) throw new Trouble('link', why);
    await clock.sleep(400 * 2 ** tries, signal);
  }
}

async function bytesAt(ctx: Copy, link: string, most: number, range: Piece['range'] = null) {
  const { res, url } = await get(ctx, link, range);
  if (!res.body) return { bytes: new Uint8Array(), url };
  const taker = new Taker(res.body, ctx.limits.stallMs);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    // Some sites send all of a file, whatever part was asked.
    const all = range && res.status !== 206 ? range.size : null;
    if (all !== null) await taker.skip(sure(range).from);
    while (!taker.over && size !== all) {
      const some = await taker.take(Math.min(MB, (all ?? most + 1) - size));
      size += some.length;
      if (size > most) throw new Fail('not_video', `More than ${most} bytes at once`);
      parts.push(some);
    }
  } catch (err) {
    ctx.check();
    throw err;
  } finally {
    taker.stop();
  }
  return { bytes: new Uint8Array(await new Blob(parts).arrayBuffer()), url };
}

async function list(ctx: Copy, link: string): Promise<{ text: string; url: string }> {
  const { bytes, url } = await bytesAt(ctx, link, MOST_LIST);
  return { text: new TextDecoder().decode(bytes), url };
}

async function choose(ctx: Copy, link: string): Promise<StreamWork> {
  const { text, url } = await list(ctx, link);
  const best = bestOf(text, url);
  const picture = { url: best?.picture ?? link, language: null, title: null, files: [] };
  return {
    tracks: [picture, ...(best?.sound ?? []).map((s) => ({ ...s, files: [] }))],
    at: { track: 0, run: 0, piece: 0, skip: 0 },
    base: null,
    kept: 0,
    done: 0,
    got: 0,
  };
}

export async function stream(ctx: Copy): Promise<Next> {
  const { work } = ctx;
  if (work.source.kind !== 'link') throw new Fail('not_video');
  work.stream ??= await choose(ctx, work.source.url);
  const s = work.stream;
  // Asked for again after a restart: the addresses of pieces often don't last.
  const lists: Run[][] = [];
  for (const track of s.tracks) {
    const { text, url } = await list(ctx, track.url);
    lists.push(piecesOf(text, url));
  }
  const all = lists.flat().reduce((n, r) => n + r.pieces.length, 0);
  await ctx.save();

  while (s.at.track < s.tracks.length) {
    const run = sure(lists[s.at.track])[s.at.run];
    if (!run) {
      s.at = { track: s.at.track + 1, run: 0, piece: 0, skip: 0 };
      continue;
    }
    await saveRun(ctx, s, run, all);
  }
  return 'mux';
}

/** Writes one row of pieces into one file. */
async function saveRun(ctx: Copy, s: StreamWork, run: Run, all: number): Promise<void> {
  const {
    limits: { chunk },
    ports: { bucket },
  } = ctx;
  if (!s.base) {
    s.base = ctx.scrap('stream');
    s.kept = 0;
    await ctx.save();
  }
  const { base } = s;
  const pieces = [...(run.head ? [run.head] : []), ...run.pieces];
  const start = { ...s.at };
  const buffer = new Uint8Array(chunk);
  let filled = 0;
  const keep = async (piece: number, skip: number) => {
    const n = s.kept;
    await ctx.stored(() => bucket.put(keyOf(base, n), buffer.slice(0, filled)));
    // How many are kept and where to go on are written down at once: a restart
    // before this makes the same object again, and one after it goes on behind it.
    s.kept++;
    s.got += filled;
    s.at = { ...s.at, piece, skip };
    filled = 0;
    ctx.moved();
    await ctx.room(s.got * 2 + 32 * chunk);
    await ctx.save();
  };
  for await (const { i, bytes } of inOrder(ctx, pieces, start.piece, !run.head)) {
    let used = i === start.piece ? start.skip : 0;
    while (used < bytes.length) {
      const some = bytes.subarray(used, used + chunk - filled);
      buffer.set(some, filled);
      filled += some.length;
      used += some.length;
      if (filled === chunk) await keep(i, used);
    }
    if (pieces[i] !== run.head) s.done++;
    await ctx.progress((s.done / all) * PULL_SHARE);
  }
  const size = s.kept * chunk + filled;
  if (filled) await ctx.stored(() => bucket.put(keyOf(base, s.kept), buffer.slice(0, filled)));
  if (!size) throw new Fail('stream_holes');
  sure(s.tracks[s.at.track]).files.push(evenly(base, size, chunk));
  s.at = { track: s.at.track, run: s.at.run + 1, piece: 0, skip: 0 };
  s.base = null;
  await ctx.save();
}

/** The pieces from `from` on, a few fetched at once, handed out in order. */
async function* inOrder(
  ctx: Copy,
  pieces: Piece[],
  from: number,
  dressed: boolean,
): AsyncGenerator<{ i: number; bytes: Uint8Array }> {
  const keys = new Map<string, Promise<Uint8Array>>();
  let biggest = 0;
  const fetched = async (p: Piece) => {
    const { bytes } = await bytesAt(ctx, p.url, MOST_PIECE, p.range);
    biggest = Math.max(biggest, bytes.length);
    if (!p.key) return dressed ? undress(bytes) : bytes;
    const { url, iv } = p.key;
    if (!keys.has(url))
      keys.set(
        url,
        bytesAt(ctx, url, MOST_KEY).then((key) => key.bytes),
      );
    return unlock(bytes, await sure(keys.get(url)), iv);
  };
  const coming: Promise<Uint8Array>[] = [];
  let next = from;
  try {
    for (let i = from; i < pieces.length; i++) {
      // One until it's known how big they are.
      const ahead = biggest ? Math.max(1, Math.min(AHEAD, Math.floor(MOST_AHEAD / biggest))) : 1;
      while (next < pieces.length && coming.length < ahead) {
        const piece = fetched(sure(pieces[next++]));
        piece.catch(() => {});
        coming.push(piece);
      }
      yield { i, bytes: await sure(coming.shift()) };
    }
  } finally {
    await Promise.allSettled(coming);
  }
}

export async function mux(ctx: Copy): Promise<Next> {
  const { work } = ctx;
  const [picture, ...sound] = sure(work.stream).tracks;
  const made = await ctx.ask(
    'mux',
    (out) => ({
      do: 'stream',
      out,
      picture: sure(picture).files.map(whole),
      sound: sound.map((t) => ({ files: t.files.map(whole), language: t.language, title: t.title })),
    }),
    { out: () => ctx.name('film'), onPct: (pct) => ctx.progress(PULL_SHARE + pct * 0.19) },
  );
  if (!made.look?.picture) throw new Fail('no_picture');
  work.look = made.look;
  await publish(ctx, {
    file: sure(made.file),
    type: 'video/mp4',
    look: made.look,
    seconds: made.seconds ?? made.look.seconds,
  });
  return 'poster';
}
