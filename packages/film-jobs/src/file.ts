// How a film is kept in the bucket: not as one object, but as a row of them, 8 MB
// each (`<base>/00000`, `<base>/00001`, …). An object is whole or it isn't there, so
// a restart, a dropped link or a stopped converter leaves nothing half written, and
// what came of a film can be read while the rest is still on its way.
//
// The first object may have another size than the rest: a film's index is made last,
// and goes in front of it (see apps/converter).
//
// Films from the Sang before this one are a single object each, and stay that way.

export const CHUNK = 8 * 1024 * 1024;

export interface File {
  base: string;
  size: number;
  /** The size of its first object. */
  head: number;
  /** The size of the others, except the last. */
  chunk: number;
  /** It isn't a row but one object, named `base` itself. `head` and `chunk` are its whole size then. */
  one?: true;
}

/** A file with every object the same size. */
export const evenly = (base: string, size: number, chunk = CHUNK): File => ({ base, size, head: chunk, chunk });

export const keyOf = (base: string, n: number): string => `${base}/${String(n).padStart(5, '0')}`;

export const countOf = ({ size, head, chunk, one }: File): number =>
  one || size <= head ? 1 : 1 + Math.ceil((size - head) / chunk);

export const keysOf = (file: File): string[] =>
  file.one ? [file.base] : Array.from({ length: countOf(file) }, (_, n) => keyOf(file.base, n));

export interface Slice {
  key: string;
  offset: number;
  length: number;
}

/** The parts of objects that make up bytes `from` to `to` (included). */
export function slices(file: File, from: number, to: number): Slice[] {
  if (file.one) return from > to ? [] : [{ key: file.base, offset: from, length: to + 1 - from }];
  const out: Slice[] = [];
  for (let at = from; at <= to; ) {
    const n = at < file.head ? 0 : 1 + Math.floor((at - file.head) / file.chunk);
    const start = n === 0 ? 0 : file.head + (n - 1) * file.chunk;
    const end = Math.min(to + 1, n === 0 ? file.head : start + file.chunk);
    out.push({ key: keyOf(file.base, n), offset: at - start, length: end - at });
    at = end;
  }
  return out;
}
