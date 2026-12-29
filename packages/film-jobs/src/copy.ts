// Copying a film from its link into the bucket:
//
//   open      ask the link, and see what it sends
//   pull      the rest of the file
//   inflate   only for a film its zip had squeezed
//   half      the link stopped partway: what came becomes a film of its own, when it's worth watching
//   carry     a new link to the same file goes on from there
//
// Then make.ts makes it play everywhere. A stream in pieces is in stream.ts.

import { Fail, Trouble } from './failure.ts';
import { evenly, keyOf, keysOf, slices } from './file.ts';
import type { CopyWork, Tail } from './job.ts';
import { publish } from './make.ts';
import { partsIn, pullLanes, pullThrough } from './pull.ts';
import { type Site, siteOf } from './site.ts';
import { indexAfter, isPlain, proofOf, sniff } from './sniff.ts';
import { sure } from './sure.ts';
import { Taker } from './taker.ts';
import type { Ctx, Next } from './work.ts';
import { startOf } from './zip.ts';

export type Copy = Ctx<CopyWork>;

const MOST_TAIL = 64 * 1024 * 1024;
const OVERLAP = 64 * 1024;
export const PULL_SHARE = 80; // of the progress, when there's an MP4 to make too

/** Will there be an MP4 to make once the file is here? */
const needsMaking = ({ ports: { box }, work }: Copy) =>
  Boolean(box) && (work.convert || !work.format || !isPlain(work.format));

const siteFor = (ctx: Copy): Site => siteOf(ctx.work.source, ctx.ports.site);

const isSqueezed = ({ source }: CopyWork) => source.kind === 'entry' && source.film.squeezed;

export async function open(ctx: Copy): Promise<Next> {
  const {
    work,
    live,
    limits: { chunk, stallMs },
    signal,
  } = ctx;
  await findEntry(ctx);
  const held = work.source.kind === 'link' && live.held?.url === work.source.url ? live.held : null;
  live.held = null;
  const site = siteFor(ctx);
  const answer = held?.answer ?? (await site.ask(0, null, signal));
  const taker = held?.taker ?? new Taker(answer.body, stallMs);
  let goesOn = false;
  try {
    const first = await taker.take(chunk);
    if (!first.length) throw new Fail('empty');
    const size = answer.size || (taker.over ? first.length : 0);
    // A squeezed film's first bytes say nothing yet.
    if (!isSqueezed(work)) {
      const elsewhere = await meet(ctx, first, size, answer.whole ? null : site);
      if (elsewhere) return elsewhere;
    }
    if (work.format === 'mp4' && !answer.whole && size) work.tail = await tailOf(ctx, site, indexAfter(first), size);
    work.raw = evenly(ctx.name('raw'), size, chunk);
    await ctx.save();
    const have = new Set<number>();
    await ctx.put(work.raw.base, 0, first, have);
    ctx.moved();
    work.lanes = !answer.whole && size > chunk && (await sendsParts(ctx, site, have));
    // A site that sends the file in one go only goes on from here, on this very connection.
    if (!work.lanes && !taker.over) {
      live.taker = taker;
      goesOn = true;
    }
    await ctx.save();
    return 'pull';
  } finally {
    if (!goesOn) taker.stop();
  }
}

/** Where in its zip the film starts, which only the zip itself says. */
async function findEntry(ctx: Copy): Promise<void> {
  const { source } = ctx.work;
  if (source.kind !== 'entry' || source.start !== undefined) return;
  const zip = siteOf({ kind: 'link', url: source.url }, ctx.ports.site);
  ctx.work.source = { ...source, start: await startOf(zip, source.film, ctx.signal) };
  await ctx.save();
}

/** The first bytes say what it is. Returns where to go on, when that isn't simply getting the rest. */
async function meet(ctx: Copy, first: Uint8Array, size: number, site: Site | null): Promise<Next | null> {
  const {
    work,
    job,
    ports: { book, box },
  } = ctx;
  const format = sniff(first);
  if (format === 'hls' && work.source.kind === 'link') {
    if (!box) throw new Fail('converter_off');
    return 'stream';
  }
  if (!format || format === 'page' || format === 'zip' || format === 'hls')
    throw new Fail('not_video', format ?? 'unknown');
  work.format = format;
  work.print = site && (await printAt(ctx, site, first, size));
  const twin = work.print ? await book.twin(job.film, work.print) : null;
  if (twin) {
    await book.merge(job.film, twin, { convert: work.convert });
    return 'end';
  }
  if (size && size > ctx.limits.biggest) throw new Fail('film_too_big');
  // While an MP4 is made of it, both files are there.
  if (size) await ctx.room(size * (needsMaking(ctx) ? 2 : 1));
  return null;
}

/** What tells the same film at another link. Null when the site doesn't send parts of it: then it's copied anyway. */
async function printAt(ctx: Copy, site: Site, first: Uint8Array, size: number): Promise<string | null> {
  try {
    return await proofOf(size, first, ctx.ports.secret, async (from, length) => {
      const { body } = await site.ask(from, from + length - 1, ctx.signal);
      const taker = new Taker(body, ctx.limits.stallMs);
      const bytes = await taker.take(length);
      taker.stop();
      return bytes;
    });
  } catch (err) {
    ctx.check();
    if (err instanceof Fail || err instanceof Trouble) return null;
    throw err;
  }
}

/** Does it send any part of the file? Asks for the second one, and keeps it. */
async function sendsParts(ctx: Copy, site: Site, have: Set<number>): Promise<boolean> {
  const {
    limits: { chunk, stallMs },
    signal,
    work: { raw },
  } = ctx;
  const length = Math.min(chunk, sure(raw).size - chunk);
  try {
    const { body } = await site.ask(chunk, chunk + length - 1, signal);
    const taker = new Taker(body, stallMs);
    const bytes = await taker.take(length);
    taker.stop();
    if (bytes.length === length) await ctx.put(sure(raw).base, 1, bytes, have);
    return true;
  } catch (err) {
    if (err instanceof Fail) return false; // it opens once, or only whole
    if (err instanceof Trouble && err.from === 'link') return true;
    throw err;
  }
}

/**
 * An MP4 may say what's in it at the very end. If the link stops halfway, the half
 * that came can't be played without that, so it's fetched first.
 */
async function tailOf(ctx: Copy, site: Site, at: number, size: number): Promise<Tail | null> {
  const {
    signal,
    limits: { stallMs, chunk },
  } = ctx;
  const length = size - at;
  if (!at || length <= 0 || length > MOST_TAIL || !ctx.ports.box) return null;
  try {
    const { body } = await site.ask(at, size - 1, signal);
    const taker = new Taker(body, stallMs);
    const base = ctx.name('tail');
    for (let n = 0, got = 0; got < length; n++) {
      const bytes = await taker.take(Math.min(chunk, length - got));
      if (!bytes.length) return null;
      await ctx.stored(() => ctx.ports.bucket.put(keyOf(base, n), bytes));
      got += bytes.length;
    }
    return { file: evenly(base, length, chunk), at };
  } catch (err) {
    ctx.check();
    if (err instanceof Trouble && err.from === 'storage') throw err;
    return null; // it's only for when the link stops, and this one may open once
  }
}

export async function pull(ctx: Copy): Promise<Next> {
  const {
    work,
    live,
    limits: { chunk, stallMs, biggest },
    signal,
    ports: { clock },
  } = ctx;
  const raw = sure(work.raw);
  const have = await ctx.have(raw.base);
  const site = siteFor(ctx);
  const share = needsMaking(ctx) ? PULL_SHARE : 97;
  let claimed = 0;
  // The puller counts from 1, objects from 0.
  const put = async (n: number, bytes: Uint8Array) => {
    await ctx.put(raw.base, n - 1, bytes, have);
    ctx.moved();
    const got = have.size * chunk;
    if (got > biggest) throw new Fail('film_too_big');
    if (!raw.size && got > claimed) {
      claimed = got + 64 * chunk;
      await ctx.room(claimed);
    }
    await ctx.progress(raw.size ? (Math.min(got, raw.size) / raw.size) * share : 0);
  };
  const common = { site, has: (n: number) => have.has(n - 1), put, signal, clock, part: chunk, stallMs };
  if (work.lanes) {
    await pullLanes({ ...common, size: raw.size });
  } else {
    let next = 1;
    while (have.has(next - 1)) next++;
    let { taker } = live;
    live.taker = null;
    if (!raw.size || next <= partsIn(raw.size, chunk)) {
      if (!taker || next !== 2) {
        taker?.stop();
        const from = (next - 1) * chunk;
        const answer = await site.ask(from, null, signal);
        if (raw.size && answer.size && answer.size !== raw.size) throw new Fail('link_changed');
        taker = new Taker(answer.body, stallMs);
        if (answer.whole) await taker.skip(from);
      }
      raw.size = await pullThrough({ ...common, size: raw.size, taker, next });
    } else taker?.stop();
  }
  work.half = null;
  await ctx.save();
  return isSqueezed(work) && !work.format ? 'inflate' : 'look';
}

/** A film its zip had squeezed: read back, and written as it was. */
export async function inflate(ctx: Copy): Promise<Next> {
  const {
    work,
    limits: { chunk, stallMs },
    ports: { bucket },
  } = ctx;
  if (work.source.kind !== 'entry') throw new Error('Only a film in a zip is squeezed');
  const { size } = work.source.film;
  const packed = sure(work.raw);
  const parts = keysOf(packed)[Symbol.iterator]();
  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      const { value: key, done } = parts.next();
      if (done) {
        out.close();
        return;
      }
      const object = await ctx.stored(() => bucket.get(key));
      if (!object) {
        out.error(new Trouble('storage', 'A part of the file is gone'));
        return;
      }
      out.enqueue(new Uint8Array(await object.arrayBuffer()));
    },
  });
  const taker = new Taker(
    body.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>),
    stallMs,
  );
  const base = ctx.name('raw');
  const have = new Set<number>();
  try {
    for (let n = 0, got = 0; got < size; n++) {
      const bytes = await taker.take(chunk);
      if (n === 0) {
        const elsewhere = await meet(ctx, bytes, size, null);
        if (elsewhere) return elsewhere;
      }
      got += bytes.length;
      if (got > size || (bytes.length < chunk && got < size))
        throw new Fail('zip_broken', 'A film isn’t as long as the zip says');
      await ctx.put(base, n, bytes, have);
      await ctx.progress(PULL_SHARE);
    }
  } catch (err) {
    ctx.check();
    throw err instanceof Trouble && err.from === 'link' ? new Fail('zip_broken', err.message) : err;
  } finally {
    taker.stop();
  }
  work.raw = evenly(base, size, chunk);
  await ctx.save();
  await ctx.erase(packed.base);
  return 'look';
}

// ---------- A link that stopped partway ----------

/** Is there enough here to make something of? */
export async function hasSome(ctx: Copy): Promise<boolean> {
  const { work } = ctx;
  return Boolean(ctx.ports.box && work.format && work.raw?.size && (await ctx.have(work.raw.base)).has(0));
}

export async function half(ctx: Copy): Promise<Next> {
  const {
    work,
    limits: { chunk, worthKeeping },
  } = ctx;
  const raw = sure(work.raw);
  const { why, detail } = sure(work.ended);
  const have = await ctx.have(raw.base);
  let came = 0;
  while (have.has(came)) came++;
  // The new link got no further than the one before: the film stays as it was.
  if (work.half && came <= work.half.came) throw new Fail(why, detail);
  const spans = [
    { ...evenly(raw.base, Math.min(raw.size, came * chunk), chunk), at: 0 },
    ...(work.tail ? [{ ...work.tail.file, at: work.tail.at }] : []),
  ];
  const input = { size: work.tail ? raw.size : came * chunk, spans };
  const made = await ctx.ask('half', (out) => ({ do: 'film', in: input, out, captions: [], partial: true }), {
    out: () => ctx.name('film'),
    onPct: (pct) => ctx.progress(PULL_SHARE + pct * 0.19),
  });
  if (!made.file || !((made.seconds ?? 0) >= worthKeeping)) throw new Fail(why, detail);
  const known = {
    file: { ...raw },
    came,
    print: work.print ?? null,
    format: sure(work.format),
    tail: work.tail ?? null,
  };
  await publish(ctx, {
    state: 'part',
    file: made.file,
    type: 'video/mp4',
    look: made.look ?? null,
    seconds: sure(made.seconds),
    half: known,
  });
  work.half = known;
  await ctx.save();
  throw new Fail(why, detail);
}

/** A new link: is it the same file? Then it goes on where the last one stopped. */
export async function carry(ctx: Copy): Promise<Next> {
  const {
    work,
    limits: { stallMs, chunk },
    signal,
    ports: { bucket },
  } = ctx;
  const had = sure(work.half);
  const at = Math.min(had.came * chunk, had.file.size);
  const from = Math.max(0, at - OVERLAP);
  await findEntry(ctx);
  const answer = await siteFor(ctx).ask(from, null, signal);
  const taker = new Taker(answer.body, stallMs);
  try {
    if (answer.size && answer.size !== had.file.size) throw new Fail('link_changed');
    if (answer.whole) await taker.skip(from);
    // The same size isn't enough: what's here has to match where the two meet.
    const theirs = await taker.take(at - from);
    let i = 0;
    for (const s of slices(had.file, from, at - 1)) {
      const ours = new Uint8Array(
        await sure(
          await ctx.stored(() => bucket.get(s.key, { range: { offset: s.offset, length: s.length } })),
        ).arrayBuffer(),
      );
      if (ours.some((b, j) => b !== theirs[i + j])) throw new Fail('link_changed');
      i += ours.length;
    }
  } finally {
    taker.stop();
  }
  await ctx.setHave(had.file.base, new Set(Array.from({ length: had.came }, (_, n) => n)));
  Object.assign(work, {
    raw: { ...had.file },
    format: had.format,
    print: had.print,
    tail: had.tail,
    lanes: !answer.whole,
  });
  await ctx.room(had.file.size * (needsMaking(ctx) ? 2 : 1));
  await ctx.save();
  return 'pull';
}
