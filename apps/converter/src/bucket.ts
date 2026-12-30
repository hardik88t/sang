// The bucket, as this container sees it: one address, answered by the job's own
// Durable Object, for the job's own files only.

const TRIES = 9;
const FIRST_WAIT = 300;
const MOST_WAIT = 15_000;
const SILENT_MS = 60_000;

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const over = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', over);
      resolve();
    };
    const timer = setTimeout(over, ms);
    signal.addEventListener('abort', over);
  });

export class Bucket {
  private readonly url: string;
  private readonly signal: AbortSignal;
  private readonly moved: () => void;

  /** `moved` is told whenever anything went in or out. */
  constructor(url: string, signal: AbortSignal, moved: () => void) {
    this.url = url;
    this.signal = signal;
    this.moved = moved;
  }

  /** A whole object, `size` bytes of it. With `from`: only the `size` bytes from there on. */
  get(key: string, size: number, from?: number): Promise<Buffer> {
    const headers: Record<string, string> = from === undefined ? {} : { range: `bytes=${from}-${from + size - 1}` };
    return this.ask('Couldn’t read a part of the film', key, { method: 'GET', headers }, async (res) => {
      // All of it instead would be gigabytes, and not the bytes that were asked for.
      if (res.ok && from !== undefined && res.status !== 206) {
        await res.body?.cancel();
        throw new Error('it sent another part');
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      if (res.ok && bytes.length < size) throw new Error('it came short');
      return bytes;
    });
  }

  put(key: string, bytes: Uint8Array): Promise<void> {
    const body = bytes as Uint8Array<ArrayBuffer>;
    return this.ask('Couldn’t save a part of the film', key, { method: 'PUT', body }, async (res) => {
      await res.arrayBuffer();
    });
  }

  delete(key: string): Promise<void> {
    return this.ask('Couldn’t clear a part of the film', key, { method: 'DELETE' }, async (res) => {
      await res.arrayBuffer();
    });
  }

  /** As often as it takes, within reason: a film of hours shouldn't end because the storage was busy for a moment. */
  private async ask<T>(
    what: string,
    key: string,
    init: { method: string; headers?: Record<string, string>; body?: Uint8Array<ArrayBuffer> },
    take: (res: Response) => Promise<T>,
  ): Promise<T> {
    const address = `${this.url}/${key.split('/').map(encodeURIComponent).join('/')}`;
    for (let tries = 1; ; tries++) {
      this.signal.throwIfAborted();
      try {
        const signal = AbortSignal.any([this.signal, AbortSignal.timeout(SILENT_MS)]);
        const res = await fetch(address, { ...init, signal });
        const taken = await take(res);
        if (!res.ok) throw new Error(`the storage answered ${res.status}`);
        this.moved();
        return taken;
      } catch (err) {
        this.signal.throwIfAborted();
        if (tries >= TRIES) throw new Error(`${what}: ${err instanceof Error ? err.message : String(err)}`);
        await wait(Math.min(MOST_WAIT, FIRST_WAIT * 2 ** (tries - 1)), this.signal);
      }
    }
  }
}
