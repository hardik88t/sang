// What a file is, going by its first bytes rather than its name or what its
// site calls it.

export type Format = 'mp4' | 'webm' | 'mkv' | 'avi' | 'ts' | 'flv' | 'mpeg' | 'wmv' | 'ogg' | 'hls' | 'zip' | 'page';

const says = (b: Uint8Array, i: number, text: string) => [...text].every((c, n) => b[i + n] === c.charCodeAt(0));
const starts = (b: Uint8Array, ...bytes: number[]) => bytes.every((x, i) => b[i] === x);

export function sniff(b: Uint8Array): Format | null {
  if (b.length < 12) return null;
  if (['ftyp', 'styp', 'moov', 'mdat', 'free', 'wide', 'skip'].some((t) => says(b, 4, t))) return 'mp4';
  if (starts(b, 0x1a, 0x45, 0xdf, 0xa3))
    return new TextDecoder('latin1').decode(b.subarray(0, 64)).includes('webm') ? 'webm' : 'mkv';
  if (says(b, 0, 'RIFF') && says(b, 8, 'AVI ')) return 'avi';
  if (says(b, 0, 'FLV')) return 'flv';
  if (says(b, 0, 'OggS')) return 'ogg';
  if (starts(b, 0x50, 0x4b, 3, 4) || starts(b, 0x50, 0x4b, 5, 6)) return 'zip';
  // On a disc (.m2ts) each packet has four bytes more, in front.
  if ((b[0] === 0x47 && (b.length < 189 || b[188] === 0x47)) || (b[4] === 0x47 && b[196] === 0x47)) return 'ts';
  if (starts(b, 0, 0, 1) && (b[3] === 0xba || b[3] === 0xb3)) return 'mpeg';
  if (starts(b, 0x30, 0x26, 0xb2, 0x75)) return 'wmv';
  const text = new TextDecoder('latin1')
    .decode(b.subarray(0, 512))
    .replace(/^\u00ef\u00bb\u00bf/, '')
    .trimStart();
  if (text.startsWith('#EXTM3U')) return 'hls';
  if (/^<(!doctype|!--|html|head|body|\?xml)/i.test(text)) return 'page';
  return null;
}

/** Browsers open these as they are, if what's inside suits them. */
export const isPlain = (format: Format): boolean => format === 'mp4' || format === 'webm';

const TYPES: Partial<Record<Format, string>> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  ogg: 'video/ogg',
};
export const typeOf = (format: Format): string => TYPES[format] ?? 'application/octet-stream';

/**
 * Where an MP4's index (its moov) starts, when that's after the picture: 0 when
 * it's within `b`, the file's first bytes, or can't be told. Without its index a
 * file that stops partway can't be played at all.
 */
export function indexAfter(b: Uint8Array): number {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 0;
  while (i + 16 <= b.length) {
    let len = view.getUint32(i);
    if (len === 1) len = Number(view.getBigUint64(i + 8));
    if (len < 8 || says(b, i + 4, 'moov')) return 0;
    if (says(b, i + 4, 'mdat')) return i + len;
    i += len;
  }
  return 0;
}

const PRINT_BYTES = 65_536;

/** The same for the same file, whatever link it comes by: its size and its first 64 KB. */
export async function printOf(size: number, first: Uint8Array): Promise<string | null> {
  if (!size || !first.length) return null;
  const sum = await crypto.subtle.digest('SHA-256', first.slice(0, PRINT_BYTES));
  return `${size}:${hex(new Uint8Array(sum).subarray(0, 16))}`;
}

export const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
