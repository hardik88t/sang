// A film's file goes into the bucket while ffmpeg is still writing it, and its place
// on this disk is given back, so the disk can be much smaller than the film. The
// first object goes last: ffmpeg comes back to it at the end, and the index goes in.
import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { type File, keyOf, type Look, type Made } from '@sang/film-jobs/converter';
import { MOST_INDEX, read, toFront } from './front.ts';
import { probe } from './look.ts';
import { type Running, run } from './run.ts';
import type { Work } from './work.ts';

const SAFE = 1024 * 1024; // the end of the file, which ffmpeg may still be writing
const AT_ONCE = 3;
/** Objects that stay on the disk behind the newest one sent: those on their way, and the end, where the index may be. */
const behind = (chunk: number) => AT_ONCE + Math.ceil(MOST_INDEX / chunk);

/**
 * Has `start` run ffmpeg into a file, and sends that to `out` as it grows.
 * With `partial`, a film that ends too soon is fine, as long as there's something of it.
 */
export async function write(
  work: Work,
  out: string,
  start: (file: string) => Running,
  { partial = false } = {},
): Promise<Made & { look: Look }> {
  const file = path.join(work.dir, 'out.mp4');
  const running = start(file);
  const upload = new Upload(work, file, out);
  try {
    await upload.follow(running);
    work.signal.throwIfAborted();
    if (work.reader.failed) throw work.reader.failed;
    if (running.code() !== 0 && !partial) throw new Error(running.why());
    const seen = await probe(file, work.signal).catch(() => null);
    if (!seen || !(seen.look.seconds > 0)) throw new Error(`Nothing came of it: ${running.why()}`);
    const { look } = seen;
    return {
      file: await upload.finish(),
      seconds: look.seconds,
      look,
      ...(look.picture ? { height: look.picture.height } : {}),
    };
  } finally {
    running.kill();
    await running.over;
    await upload.close();
    await fs.rm(file, { force: true });
  }
}

class Upload {
  private readonly work: Work;
  private readonly path: string;
  private readonly base: string;
  private file: FileHandle | null = null;
  /** On their way. One that failed stays, so that whoever waits next hears of it. */
  private readonly going = new Set<Promise<void>>();
  /** The next object to send, and the first whose place on the disk isn't given back. */
  private next = 1;
  private held = 1;
  /** Giving back can take seconds on a busy disk. One at a time. */
  private givingBack: Promise<void> | null = null;
  /** Not every disk can. A film that fits on it is made all the same. */
  private canGiveBack = true;

  constructor(work: Work, file: string, base: string) {
    this.work = work;
    this.path = file;
    this.base = base;
  }

  /** Sends what ffmpeg is done with, until it's over. */
  async follow(ffmpeg: Running): Promise<void> {
    const { chunk, disk } = this.work.settings;
    let isPaused = false;
    for (;;) {
      const isOver = ffmpeg.code() !== null; // asked before the size, which is final only then
      const size = await this.size();
      const isReady = (this.next + 1) * chunk + SAFE <= size;
      this.giveBack();
      if (isReady && this.going.size < AT_ONCE) {
        this.send(this.next++);
        continue;
      }
      if (isOver && !isReady) break;
      const waiting = size - (this.canGiveBack ? Math.min(this.next, this.held + behind(chunk)) : this.next) * chunk;
      if (!isPaused && waiting > disk) {
        ffmpeg.pause();
        isPaused = true;
      } else if (isPaused && (waiting < disk / 2 || !(isReady || this.givingBack))) {
        ffmpeg.goOn();
        isPaused = false;
      }
      // ffmpeg is heard also while the bucket and the disk are at work: it would fill the disk behind them.
      await Promise.race([
        ...this.going,
        ...(this.givingBack ? [this.givingBack] : []),
        ...(isPaused || isOver ? [] : [ffmpeg.news()]),
      ]);
    }
    await this.givingBack;
    await Promise.all(this.going);
  }

  /** Sends the rest, with the index in front. */
  async finish(): Promise<File> {
    const { bucket, settings } = this.work;
    const { chunk } = settings;
    const { file } = this;
    if (!file) throw new Error('There’s no film to send');
    const size = await this.size();
    const front = await toFront(file, size);
    const end = front?.end ?? size;
    const count = Math.max(1, Math.ceil(end / chunk));
    // The last one may have been sent already, with some of the index in it.
    for (let n = Math.max(1, Math.min(this.next, count - 1)); n < count; n++)
      await bucket.put(keyOf(this.base, n), await read(file, n * chunk, Math.min(chunk, end - n * chunk)));
    for (let n = count; n < this.next; n++) await bucket.delete(keyOf(this.base, n));
    let head = await read(file, 0, Math.min(chunk, end));
    if (front) head = Buffer.concat([head.subarray(0, front.after), front.index, head.subarray(front.after)]);
    await bucket.put(keyOf(this.base, 0), head);
    return { base: this.base, size, head: head.length, chunk };
  }

  async close(): Promise<void> {
    await Promise.allSettled([...this.going, this.givingBack]);
    await this.file?.close();
  }

  private async size(): Promise<number> {
    this.file ??= await fs.open(this.path).catch(() => null); // ffmpeg hasn't made it yet
    return this.file ? (await this.file.stat()).size : 0;
  }

  private send(n: number): void {
    const { file } = this;
    if (!file) return;
    const { bucket, settings } = this.work;
    const sent: Promise<void> = read(file, n * settings.chunk, settings.chunk)
      .then((bytes) => bucket.put(keyOf(this.base, n), bytes))
      .then(() => {
        this.going.delete(sent);
      });
    sent.catch(() => {}); // it's heard of when `going` is next waited for
    this.going.add(sent);
  }

  /** Gives back the place of what was sent, but for the end, where the index may be: that's read again. */
  private giveBack(): void {
    const { chunk } = this.work.settings;
    const until = this.next - behind(chunk);
    if (until <= this.held || this.givingBack || !this.canGiveBack) return;
    const hole = ['-o', String(this.held * chunk), '-l', String((until - this.held) * chunk)];
    this.givingBack = run('fallocate', ['--punch-hole', ...hole, this.path], this.work.signal)
      .then(() => {
        this.held = until;
      })
      .catch((err: unknown) => {
        this.canGiveBack = false;
        if (!this.work.signal.aborted) console.warn('The disk keeps what was sent:', err);
      })
      .finally(() => {
        this.givingBack = null;
      });
  }
}
