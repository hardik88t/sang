import { describe, expect, it } from 'vitest';
import { createCutter, withLengths } from '../../src/features/playback/player/pieces/cut.ts';

const UNITS = 1_000;
interface Picture {
  decoded: number;
  shown: number;
  lasts: number;
  bytes: number[];
  key: boolean;
}

/** Reads a piece as a browser would. */
function read(piece: Uint8Array): { number: number; pictures: Picture[] } {
  const view = new DataView(piece.buffer, piece.byteOffset, piece.byteLength);
  const name = (at: number) => String.fromCharCode(...piece.subarray(at + 4, at + 8));
  const inside = (from: number, to: number): Map<string, number> => {
    const boxes = new Map<string, number>();
    for (let at = from; at < to; at += view.getUint32(at)) boxes.set(name(at), at);
    return boxes;
  };
  const top = inside(0, piece.length);
  const moof = top.get('moof') ?? -1;
  const inMoof = inside(moof + 8, moof + view.getUint32(moof));
  const traf = inMoof.get('traf') ?? -1;
  const inTraf = inside(traf + 8, traf + view.getUint32(traf));
  const trun = inTraf.get('trun') ?? -1;
  let decoded = Number(view.getBigUint64((inTraf.get('tfdt') ?? 0) + 12));
  let at = moof + view.getUint32(trun + 16);
  const pictures = Array.from({ length: view.getUint32(trun + 12) }, (_, i) => {
    const one = trun + 20 + i * 16;
    const [lasts, bytes, flags] = [view.getUint32(one), view.getUint32(one + 4), view.getUint32(one + 8)];
    const later = view.getInt32(one + 12); // may be less than nothing
    const picture = {
      decoded,
      shown: decoded + later,
      lasts,
      bytes: [...piece.subarray(at, at + bytes)],
      key: flags === 0x02000000,
    };
    decoded += lasts;
    at += bytes;
    return picture;
  });
  expect(at).toBe(piece.length);
  return { number: view.getUint32((inMoof.get('mfhd') ?? 0) + 12), pictures };
}

/** `shown`: in the order they're decoded in, counted in pictures. */
function cutAll(shown: number[], { fps = 25, from = 0 } = {}) {
  const cutter = createCutter({ track: 1, units: UNITS });
  const pieces: Uint8Array[] = [];
  for (const [i, n] of shown.entries()) {
    const piece = cutter.add({ data: Uint8Array.of(i, i, n), time: from + n / fps, key: i === 0 });
    if (piece) pieces.push(piece);
  }
  const last = cutter.end();
  if (last) pieces.push(last);
  return pieces.map(read);
}

describe('cutting the picture into pieces', () => {
  it('leaves nothing out, in pieces of about half a second', () => {
    const pieces = cutAll(Array.from({ length: 100 }, (_, i) => i));
    const pictures = pieces.flatMap((p) => p.pictures);
    expect(pictures.map((p) => p.shown)).toEqual(Array.from({ length: 100 }, (_, i) => i * 40));
    expect(pictures.map((p) => p.bytes[0])).toEqual(Array.from({ length: 100 }, (_, i) => i));
    expect(pictures.map((p) => p.key).filter(Boolean)).toHaveLength(1);
    expect(pieces.map((p) => p.number)).toEqual(pieces.map((_, i) => i + 1));
    for (const { pictures: some } of pieces.slice(0, -1)) expect(some.length).toBeLessThanOrEqual(14);
  });

  it('each picture follows the one before it without a gap', () => {
    const pictures = cutAll(
      Array.from({ length: 60 }, (_, i) => i),
      { fps: 24 },
    ).flatMap((p) => p.pictures);
    for (const [i, p] of pictures.entries())
      if (i) expect(p.decoded).toBe((pictures[i - 1]?.decoded ?? 0) + (pictures[i - 1]?.lasts ?? 0));
    expect(pictures.at(-1)?.lasts).toBeGreaterThan(40);
  });

  it('pictures that come before the ones they lean on are shown at their own time', () => {
    // I P B B P B B: the usual order of a film from a disc.
    const shown = [0, 3, 1, 2, 6, 4, 5, 9, 7, 8, 12, 10, 11, 15, 13, 14, 18, 16, 17, 21, 19, 20, 24, 22, 23];
    const pictures = cutAll(shown, { from: 7_200 }).flatMap((p) => p.pictures);
    const lateness = pictures.map((p, i) => p.shown - (7_200_000 + (shown[i] ?? 0) * 40));
    expect(new Set(lateness)).toEqual(new Set([0]));
    expect(pictures.map((p) => p.decoded)).toEqual(pictures.map((p) => p.decoded).toSorted((a, b) => a - b));
  });

  it('has nothing to give when nothing came', () => {
    expect(createCutter({ track: 1, units: UNITS }).end()).toBeNull();
  });
});

describe('a picture from a broadcast', () => {
  it('has the length of each part in front of it instead of a mark', () => {
    const marked = Uint8Array.of(0, 0, 0, 1, 9, 16, 0, 0, 1, 101, 7, 7, 0, 0, 0, 1, 65, 3);
    expect([...withLengths(marked)]).toEqual([0, 0, 0, 2, 9, 16, 0, 0, 0, 3, 101, 7, 7, 0, 0, 0, 2, 65, 3]);
  });
  it('is left alone when it has no marks', () => {
    const plain = Uint8Array.of(5, 6, 7);
    expect(withLengths(plain)).toBe(plain);
  });
});
