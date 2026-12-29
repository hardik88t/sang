// Writes captions as pictures, the way Blu-rays have them (PGS): nothing else here can make them.
//   node test/pgs.ts out.sup
// Each is a white block of its own width, low in the middle: from second 1 to 3, from 4 to 6, and from 7 to 9.
import { writeFileSync } from 'node:fs';

const [W, H] = [320, 180];
const HEIGHT = 20;
const u16 = (n: number) => [n >> 8, n & 255];
const u24 = (n: number) => [n >> 16, ...u16(n & 65535)];

/** One piece: when, what kind, and what's in it. Time counts 90,000 to the second. */
const piece = (at: number, kind: number, body: number[]) => {
  const head = Buffer.alloc(13);
  head.write('PG');
  head.writeUInt32BE(at * 90_000, 2);
  head.writeUInt8(kind, 10);
  head.writeUInt16BE(body.length, 11);
  return Buffer.concat([head, Buffer.from(body)]);
};
const [PALETTE, OBJECT, SCREEN, WINDOW, END] = [0x14, 0x15, 0x16, 0x17, 0x80];

function show(at: number, number: number, width: number): Buffer[] {
  const place = [...u16((W - width) / 2), ...u16(H - HEIGHT - 10)];
  // A row: this many of colour 1, then the row's end.
  const picture = Array.from({ length: HEIGHT }, () => [0, 0x80 | 0x40 | (width >> 8), width & 255, 1, 0, 0]).flat();
  return [
    // The whole screen: its size, a new start, one thing on it, and where.
    piece(at, SCREEN, [...u16(W), ...u16(H), 0x10, ...u16(number), 0x80, 0, 0, 1, ...u16(0), 0, 0, ...place]),
    piece(at, WINDOW, [1, 0, ...place, ...u16(width), ...u16(HEIGHT)]),
    // Colour 1: white, and not see-through.
    piece(at, PALETTE, [0, 0, 1, 235, 128, 128, 255]),
    piece(at, OBJECT, [...u16(0), 0, 0xc0, ...u24(picture.length + 4), ...u16(width), ...u16(HEIGHT), ...picture]),
    piece(at, END, []),
  ];
}
const clear = (at: number, number: number): Buffer[] => [
  piece(at, SCREEN, [...u16(W), ...u16(H), 0x10, ...u16(number), 0, 0, 0, 0]),
  piece(at, END, []),
];

const all = [100, 160, 220].flatMap((width, i) => [
  ...show(1 + i * 3, i * 2, width),
  ...clear(3 + i * 3, i * 2 + 1),
]);
const out = process.argv[2];
if (!out) throw new Error('Where to?');
writeFileSync(out, Buffer.concat(all));
