// A zip of films.
import fs from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';

const SQUEEZED = 8;

/** Films usually come as they are. `squeezed` ones have to be unpacked on the way, from their start. */
export function makeZip(to: string, files: { name: string; file: string; squeezed?: boolean }[]): string {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, file, squeezed } of files) {
    const whole = fs.readFileSync(file);
    const bytes = squeezed ? deflateRawSync(whole) : whole;
    const title = Buffer.from(name);
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0);
    about.writeUInt16LE(0x800, 2);
    if (squeezed) about.writeUInt16LE(SQUEEZED, 4);
    about.writeUInt32LE(crc32(whole), 10);
    about.writeUInt32LE(bytes.length, 14);
    about.writeUInt32LE(whole.length, 18);
    about.writeUInt16LE(title.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), about, title, bytes);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), about, place, title);
    at += 30 + title.length + bytes.length;
  }
  const index = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(at, 16);
  fs.writeFileSync(to, Buffer.concat([...parts, index, end]));
  return to;
}
