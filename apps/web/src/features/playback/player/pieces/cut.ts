// A picture cut into short pieces a browser takes one by one (fragmented MP4, ISO/IEC 14496-12). The media tools make
// such pieces too, but only from one key picture to the next: often ten seconds of film before anything shows.

/** One picture, in the order they are decoded in. Times in seconds. */
export interface Frame {
  data: Uint8Array;
  /** When it's on the screen. */
  time: number;
  key: boolean;
}
/** The same with when it's decoded, in the piece's own units. */
interface Cut {
  data: Uint8Array;
  key: boolean;
  shown: number;
  decoded: number;
  lasts: number;
}

const text = (name: string) => [...name].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u64 = (n: number) => [...u32(Math.floor(n / 2 ** 32)), ...u32(n % 2 ** 32)];
const box = (name: string, ...inside: number[][]) => {
  const bytes = inside.flat();
  return [...u32(bytes.length + 8), ...text(name), ...bytes];
};

const KEY = 0x02000000;
const LEANS_ON_OTHERS = 0x01010000;
/** Where the pictures are, and for each: how long, how many bytes, what kind, shown how much later than decoded. */
const TRUN = 0x01000f01;
const BASE_IS_MOOF = 0x00020000;

function piece(track: number, number: number, frames: readonly Cut[]): Uint8Array<ArrayBuffer> {
  const [first] = frames;
  if (!first) return new Uint8Array(0);
  const head = (start: number) =>
    box(
      'moof',
      box('mfhd', u32(0), u32(number)),
      box(
        'traf',
        box('tfhd', u32(BASE_IS_MOOF), u32(track)),
        box('tfdt', u32(0x01000000), u64(first.decoded)),
        box(
          'trun',
          u32(TRUN),
          u32(frames.length),
          u32(start),
          ...frames.map((f) => [
            ...u32(f.lasts),
            ...u32(f.data.length),
            ...u32(f.key ? KEY : LEANS_ON_OTHERS),
            ...u32(f.shown - f.decoded),
          ]),
        ),
      ),
    );
  const size = frames.reduce((sum, f) => sum + f.data.length, 0);
  const moof = head(head(0).length + 8);
  const all = new Uint8Array(moof.length + 8 + size);
  all.set(moof);
  all.set([...u32(size + 8), ...text('mdat')], moof.length);
  let at = moof.length + 8;
  for (const f of frames) {
    all.set(f.data, at);
    at += f.data.length;
  }
  return all;
}

/** A picture may be shown after as many later ones as this. */
const REORDER = 17;

/**
 * Takes the pictures as they come and gives pieces of about `every` seconds. A file says when a picture is shown, not
 * when it's decoded: the nth to be decoded gets the nth time anything is shown at.
 */
export function createCutter({ track, units }: { track: number; units: number }, every = 0.5) {
  const waiting: { data: Uint8Array; key: boolean; shown: number }[] = [];
  const times: number[] = []; // when those are shown, in order
  let done: Omit<Cut, 'lasts'>[] = [];
  let pieces = 0;

  function settle(all: boolean) {
    while (waiting.length > (all ? 0 : REORDER)) {
      const frame = waiting.shift();
      const decoded = times.shift();
      if (frame && decoded !== undefined) done.push({ ...frame, decoded });
    }
  }
  function cut(all: boolean): Uint8Array<ArrayBuffer> | null {
    const first = done[0];
    const last = done.at(-1);
    if (!first || !last || (!all && last.decoded - first.decoded < every * units)) return null;
    // The last one stays, for the next piece: how long it lasts is known when the one after it is.
    const going = all ? done : done.slice(0, -1);
    const usual = Math.max(1, Math.round((last.decoded - first.decoded) / Math.max(1, done.length - 1)));
    const frames = going.map((f, i) => ({ ...f, lasts: (done[i + 1]?.decoded ?? f.decoded + usual) - f.decoded }));
    done = all ? [] : [last];
    return piece(track, ++pieces, frames);
  }

  return {
    /** A piece, when there's enough for one. */
    add({ data, time, key }: Frame): Uint8Array<ArrayBuffer> | null {
      const shown = Math.round(time * units);
      waiting.push({ data, key, shown });
      const at = times.findLastIndex((t) => t <= shown) + 1;
      times.splice(at, 0, shown);
      settle(false);
      return cut(false);
    },
    /** What's left. */
    end(): Uint8Array<ArrayBuffer> | null {
      settle(true);
      return cut(true);
    },
  };
}

/** Where a box starts in a file's head, by its name. -1: it isn't there. */
function find(bytes: Uint8Array, name: string): number {
  const [a, b, c, d] = text(name);
  for (let i = 4; i + 4 <= bytes.length; i++)
    if (bytes[i] === a && bytes[i + 1] === b && bytes[i + 2] === c && bytes[i + 3] === d) return i - 4;
  return -1;
}

/** The head alone of a file in pieces, with its track's number and the units its times are in. */
export function headOf(file: Uint8Array): { head: Uint8Array<ArrayBuffer>; track: number; units: number } | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const [moov, trex, mdhd] = [find(file, 'moov'), find(file, 'trex'), find(file, 'mdhd')];
  if (moov < 0 || trex < 0 || mdhd < 0) return null;
  const long = file[mdhd + 8] === 1;
  return {
    head: file.slice(0, moov + view.getUint32(moov)),
    track: view.getUint32(trex + 12),
    units: view.getUint32(mdhd + (long ? 28 : 20)),
  };
}

/** Pictures from a broadcast have marks between their parts. In an MP4 each part has its length in front instead. */
export function withLengths(data: Uint8Array): Uint8Array {
  const parts: [from: number, to: number][] = [];
  let from = -1;
  for (let i = 0; i + 2 < data.length; i++) {
    if (data[i] !== 0 || data[i + 1] !== 0 || data[i + 2] !== 1) continue;
    if (from >= 0) parts.push([from, i > 0 && data[i - 1] === 0 ? i - 1 : i]);
    from = i + 3;
    i += 2;
  }
  if (from < 0) return data;
  parts.push([from, data.length]);
  const all = new Uint8Array(parts.reduce((sum, [a, b]) => sum + 4 + b - a, 0));
  let at = 0;
  for (const [a, b] of parts) {
    all.set(u32(b - a), at);
    all.set(data.subarray(a, b), at + 4);
    at += 4 + b - a;
  }
  return all;
}
