// A film's folder in the browser's private files: `7` is its eighth piece, whole, and `7.part` one that's being
// filled. Only this worker writes. The service worker reads whole pieces by itself.
import { type FilmDisk, Trouble } from '@sang/device-films';

/** In every browser that has these files, and not in TypeScript's list yet. */
interface Movable {
  move(name: string): Promise<void>;
}

/** Each part that's being filled stays open. A jump leaves one behind. */
const MOST_OPEN = 6;

const films = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('films', { create: true });
/** The pieces of one film. Fails when nothing of it is here. */
export const folder = async (id: string) => (await films()).getDirectoryHandle(id);

/** Poster, captions and such, which play along with the film. In a cache of its own, so they go when it goes. */
export const extrasOf = (id: string) => `sang:film:${id}`;

class Folder implements FilmDisk {
  readonly #id: string;
  readonly #whole = new Map<number, File>();
  readonly #open = new Map<number, FileSystemSyncAccessHandle>();
  #directory: Promise<FileSystemDirectoryHandle> | null = null;
  /** One thing at a time: a file can't be opened twice. */
  #last: Promise<unknown> = Promise.resolve();

  constructor(id: string) {
    this.#id = id;
  }

  write = (piece: number, at: number, bytes: Uint8Array) =>
    this.#next(async () => {
      if (await this.#file(piece)) return;
      const file = await this.#part(piece, true);
      try {
        // It can also write a part of them without a word.
        if (file.write(bytes as Uint8Array<ArrayBuffer>, { at }) < bytes.length) throw new Trouble('full');
      } catch (error) {
        throw isFull(error) ? new Trouble('full') : error;
      }
    });

  read = (piece: number, at: number, length: number) =>
    this.#next(async () => {
      const whole = await this.#file(piece);
      const bytes = whole ? new Uint8Array(await whole.slice(at, at + length).arrayBuffer()) : new Uint8Array(length);
      const got = whole ? bytes.length : (await this.#part(piece, false)).read(bytes, { at });
      if (got !== length) throw new Error(`Piece ${piece} is too short`);
      return bytes;
    });

  finish = (piece: number) =>
    this.#next(async () => {
      if (await this.#file(piece)) return;
      this.#close(piece);
      const file = await (await this.#place()).getFileHandle(`${piece}.part`);
      await (file as unknown as Movable).move(`${piece}`);
    });

  drop = (piece: number) =>
    this.#next(async () => {
      this.#close(piece);
      this.#whole.delete(piece);
      const place = await this.#place();
      for (const name of [`${piece}`, `${piece}.part`]) await place.removeEntry(name).catch(() => {});
    });

  flush = () =>
    this.#next(async () => {
      for (const file of this.#open.values()) file.flush();
    });

  close = () =>
    this.#next(async () => {
      for (const piece of [...this.#open.keys()]) this.#close(piece);
      this.#whole.clear();
    });

  remove = async () => {
    await this.close();
    await this.#next(async () => {
      this.#directory = null;
      await (await films()).removeEntry(this.#id, { recursive: true }).catch(() => {});
      await caches.delete(extrasOf(this.#id));
    });
  };

  #next<T>(work: () => Promise<T>): Promise<T> {
    const now = this.#last.then(work);
    this.#last = now.catch(() => {});
    return now;
  }

  #place(): Promise<FileSystemDirectoryHandle> {
    this.#directory ??= films().then((all) => all.getDirectoryHandle(this.#id, { create: true }));
    this.#directory.catch(() => {
      this.#directory = null;
    });
    return this.#directory;
  }

  async #file(piece: number): Promise<File | null> {
    const known = this.#whole.get(piece);
    if (known || this.#open.has(piece)) return known ?? null;
    try {
      const file = await (await (await this.#place()).getFileHandle(`${piece}`)).getFile();
      this.#whole.set(piece, file);
      return file;
    } catch {
      return null;
    }
  }

  async #part(piece: number, create: boolean): Promise<FileSystemSyncAccessHandle> {
    const known = this.#open.get(piece);
    if (known) return known;
    const [oldest] = this.#open.keys();
    if (oldest !== undefined && this.#open.size >= MOST_OPEN) this.#close(oldest);
    const file = await (await this.#place()).getFileHandle(`${piece}.part`, { create });
    const handle = await file.createSyncAccessHandle();
    this.#open.set(piece, handle);
    return handle;
  }

  #close(piece: number) {
    this.#open.get(piece)?.close();
    this.#open.delete(piece);
  }
}

const isFull = (error: unknown) => error instanceof DOMException && error.name === 'QuotaExceededError';

const known = new Map<string, Folder>();
export function diskOf(id: string): FilmDisk {
  let found = known.get(id);
  if (!found) {
    found = new Folder(id);
    known.set(id, found);
  }
  return found;
}

/** Clears every film but these. */
export async function clear(but: readonly string[]): Promise<void> {
  const all = await films();
  for await (const id of all.keys()) if (!but.includes(id)) await all.removeEntry(id, { recursive: true });
  for (const name of await caches.keys())
    if (name.startsWith(extrasOf('')) && !but.some((id) => name === extrasOf(id))) await caches.delete(name);
}
