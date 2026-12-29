// What's in a zip at a link, read from its end, where a zip lists its files.
// Nothing else of the zip is asked for: each film is copied straight out of it.

import { Fail, Trouble } from './failure.ts';
import type { Site } from './site.ts';
import { sure } from './sure.ts';
import { Taker } from './taker.ts';

export interface ZipFilm {
  /** Its place among all of the zip's files, which is what it's known by. */
  n: number;
  /** With its folders. */
  name: string;
  size: number;
  /** How much of the zip it takes. */
  packed: number;
  /** Squeezed. Films nearly never are. */
  squeezed: boolean;
  /** Where its header starts. */
  at: number;
}

export interface ZipList {
  size: number;
  films: ZipFilm[];
}

const TAIL = 65_558; // the end record, and a comment of up to 64 KB
const MOST_LIST = 8 * 1024 * 1024;
const MOST_FILMS = 2000;
export const FILM_NAME = /\.(mp4|m4v|webm|mov|mkv|avi|ogv|ts|m2ts|mpg|mpeg|wmv|flv)$/i;

const u64 = (view: DataView, at: number) => Number(view.getBigUint64(at, true));
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

async function some(site: Site, from: number, size: number, signal: AbortSignal): Promise<Uint8Array> {
  const { body } = await site.ask(from, from + size - 1, signal);
  const taker = new Taker(body);
  const bytes = await taker.take(size);
  taker.stop();
  if (bytes.length < size) throw new Trouble('link', 'The zip came short');
  return bytes;
}

/** The zip's whole size, which also says whether its site sends part of a file. */
async function sizeOf(site: Site, signal: AbortSignal): Promise<number> {
  const { size, body } = await site.ask(0, 3, signal);
  const taker = new Taker(body);
  const start = await taker.take(4);
  taker.stop();
  if (start[0] !== 0x50 || start[1] !== 0x4b) throw new Fail('zip_broken', 'Not a zip');
  if (!size) throw new Fail('link_whole_only', 'It doesn’t say how big the zip is');
  return size;
}

export async function listZip(site: Site, { most, signal }: { most: number; signal: AbortSignal }): Promise<ZipList> {
  const size = await sizeOf(site, signal);
  if (size > most) throw new Fail('zip_too_big', String(size));
  const tail = await some(site, Math.max(0, size - TAIL), Math.min(TAIL, size), signal);
  const t = viewOf(tail);
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--)
    if (t.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Fail('zip_broken', 'No end record');
  let length = t.getUint32(end + 12, true);
  let at = t.getUint32(end + 16, true);
  if (t.getUint16(end + 10, true) === 0xffff || length === 0xffffffff || at === 0xffffffff) {
    if (end < 20 || t.getUint32(end - 20, true) !== 0x07064b50) throw new Fail('zip_broken', 'No big end record');
    const big = viewOf(await some(site, u64(t, end - 20 + 8), 56, signal));
    if (big.getUint32(0, true) !== 0x06064b50) throw new Fail('zip_broken', 'No big end record');
    length = u64(big, 40);
    at = u64(big, 48);
  }
  if (length > MOST_LIST || at + length > size) throw new Fail('zip_broken', 'Its list is too long');
  const first = size - tail.length;
  const list = at >= first ? tail.subarray(at - first, at - first + length) : await some(site, at, length, signal);
  const films = filmsIn(list);
  if (!films.length) throw new Fail('zip_empty');
  return { size, films };
}

/** The films in a zip's list, in watching order. Leaves out folders, hidden files, locked ones and anything else. */
function filmsIn(list: Uint8Array): ZipFilm[] {
  const d = viewOf(list);
  const text = new TextDecoder();
  const films: ZipFilm[] = [];
  let p = 0;
  for (let n = 0; p + 46 <= list.length && d.getUint32(p, true) === 0x02014b50; n++) {
    const flags = d.getUint16(p + 8, true);
    const method = d.getUint16(p + 10, true);
    let packed = d.getUint32(p + 20, true);
    let size = d.getUint32(p + 24, true);
    const nameSize = d.getUint16(p + 28, true);
    const extraSize = d.getUint16(p + 30, true);
    let at = d.getUint32(p + 42, true);
    const extra = p + 46 + nameSize;
    const name = text.decode(list.subarray(p + 46, extra));
    // Sizes and places too big for four bytes are kept apart, only those, in this order.
    for (let x = extra; x + 4 <= extra + extraSize; x += 4 + d.getUint16(x + 2, true)) {
      if (d.getUint16(x, true) !== 1) continue;
      let y = x + 4;
      const next = () => {
        const v = u64(d, y);
        y += 8;
        return v;
      };
      if (size === 0xffffffff) size = next();
      if (packed === 0xffffffff) packed = next();
      if (at === 0xffffffff) at = next();
    }
    p = extra + extraSize + d.getUint16(p + 32, true);
    const base = sure(name.split('/').pop());
    const hidden = base.startsWith('.') || /(^|\/)__MACOSX\//.test(name);
    if (hidden || !FILM_NAME.test(base) || flags & 1 || (method !== 0 && method !== 8) || !size) continue;
    films.push({ n, name, size, packed, squeezed: method === 8, at });
    if (films.length > MOST_FILMS) throw new Fail('zip_broken', 'Too many films');
  }
  return films.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/** Where a film's own bytes start: after a header whose size only the zip itself says. */
export async function startOf(site: Site, film: ZipFilm, signal: AbortSignal): Promise<number> {
  const head = viewOf(await some(site, film.at, 30, signal));
  if (head.getUint32(0, true) !== 0x04034b50) throw new Fail('link_changed', 'The zip changed since it was opened');
  return film.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
}

/** A film's name for people: its file name, without what kind of file it is. */
export const titleOf = (name: string): string => sure(name.split('/').pop()).replace(/\.[a-z0-9]{2,4}$/i, '');
