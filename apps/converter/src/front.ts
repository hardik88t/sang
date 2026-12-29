// An MP4 says what's in it in its index (moov), which ffmpeg writes last. A player
// wants it first: then the first request already has all it needs, and a film that's
// only partly on a device plays. Here it's moved to the front without writing the
// film again: the index goes into the first object, and only where the film's
// samples are has to be told anew, by as much as they move up.
import type { FileHandle } from 'node:fs/promises';

export interface Front {
  /** The end of the file's first box, which says it's an MP4: the index goes there. */
  after: number;
  /** Where the index was, which is where the film ends now. */
  end: number;
  index: Buffer;
}

/** More than the index of any film Sang takes: ten hours with ten sound tracks have about 60 MB. */
export const MOST_INDEX = 96 * 1024 * 1024;

const HOLDERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

export async function read(file: FileHandle, at: number, size: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(size);
  for (let got = 0; got < size; ) {
    const { bytesRead } = await file.read(bytes, got, size - got, at + got);
    if (!bytesRead) throw new Error('The film’s file is shorter than it says');
    got += bytesRead;
  }
  return bytes;
}

/** Says that everything is `by` bytes further on. False when a number doesn't fit any more. */
function shift(index: Buffer, by: number, from = 0, to = index.length): boolean {
  for (let at = from; at + 8 <= to; ) {
    const size = index.readUInt32BE(at);
    const name = index.toString('latin1', at + 4, at + 8);
    if (size < 8 || at + size > to) return false;
    if (HOLDERS.has(name)) {
      if (!shift(index, by, at + 8, at + size)) return false;
    } else if (name === 'stco' || name === 'co64') {
      const wide = name === 'co64' ? 8 : 4;
      const count = index.readUInt32BE(at + 12);
      if (16 + count * wide > size) return false;
      for (let i = 0, p = at + 16; i < count; i++, p += wide) {
        if (wide === 8) index.writeBigUInt64BE(index.readBigUInt64BE(p) + BigInt(by), p);
        else {
          const moved = index.readUInt32BE(p) + by;
          if (moved > 0xffffffff) return false;
          index.writeUInt32BE(moved, p);
        }
      }
    }
    at += size;
  }
  return true;
}

/** The index of a finished MP4, ready to go in front. Null when it had better stay where it is. */
export async function toFront(file: FileHandle, size: number): Promise<Front | null> {
  let after = 0;
  for (let at = 0; at + 8 <= size; ) {
    const head = await read(file, at, Math.min(16, size - at));
    const name = head.toString('latin1', 4, 8);
    const said = head.readUInt32BE(0);
    const length = said === 1 ? Number(head.readBigUInt64BE(8)) : said === 0 ? size - at : said;
    if (length < 8) return null;
    if (name === 'ftyp') after = at + length;
    if (name === 'moov') {
      if (!after || at + length !== size || length > MOST_INDEX) return null;
      const index = await read(file, at, length);
      return shift(index, length) ? { after, end: at, index } : null;
    }
    at += length;
  }
  return null;
}
