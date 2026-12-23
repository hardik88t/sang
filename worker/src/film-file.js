// What a video file is, going by its first bytes rather than its name or what
// its site calls it.

const at = (b, i, text) => [...text].every((c, n) => b[i + n] === c.charCodeAt(0));

// 'mp4', 'webm', 'mkv', 'avi', 'ts', 'flv', 'mpeg', 'wmv', 'ogg', 'hls', 'page' (a web
// page) or null when it's none of those.
export function sniff(b) {
  if (!b || b.length < 12) return null;
  if (['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip'].some((t) => at(b, 4, t))) return 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    return new TextDecoder('latin1').decode(b.subarray(0, 64)).includes('webm') ? 'webm' : 'mkv';
  }
  if (at(b, 0, 'RIFF') && at(b, 8, 'AVI ')) return 'avi';
  if (at(b, 0, 'FLV')) return 'flv';
  if (at(b, 0, 'OggS')) return 'ogg';
  if (b[0] === 0x47 && (b.length < 189 || b[188] === 0x47)) return 'ts';
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && (b[3] === 0xba || b[3] === 0xb3)) return 'mpeg';
  if (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xb2 && b[3] === 0x75) return 'wmv';
  const start = new TextDecoder('latin1').decode(b.subarray(0, 512)).trimStart();
  if (start.startsWith('#EXTM3U')) return 'hls';
  if (/^<(!doctype|html|head|body|\?xml)/i.test(start)) return 'page';
  return null;
}

// Every browser Sang is for plays these as they are, codecs allowing.
export const PLAIN = new Set(['mp4', 'webm']);
export const TYPE_OF = { mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', ts: 'video/mp2t' };

// The film's whole size, from a Range answer or a plain one. 0 when it isn't said.
export function sizeFrom(res) {
  const all = /\/(\d+)\s*$/.exec(res.headers.get('Content-Range') || '');
  if (all) return Number(all[1]);
  return res.status === 200 && !res.headers.get('Content-Encoding') ? Number(res.headers.get('Content-Length')) || 0 : 0;
}

// Where the list of what's in an MP4 (its moov) starts, reading its top-level
// parts from the first bytes: 0 when it's within them or can't be told.
export function moovAfter(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 0;
  while (i + 16 <= b.length) {
    let len = view.getUint32(i);
    if (len === 1) len = Number(view.getBigUint64(i + 8));
    if (len < 8 || at(b, i + 4, 'moov')) return 0;
    if (at(b, i + 4, 'mdat')) return i + len;
    i += len;
  }
  return 0;
}

// The same for the same file, whatever link it comes by: its size and first 64 KB.
export const PRINT_BYTES = 65_536;
export async function printOf(size, first) {
  if (!size || !first?.length) return null;
  const sum = await crypto.subtle.digest('SHA-256', first.slice(0, PRINT_BYTES));
  return `${size}:${[...new Uint8Array(sum)].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** What a link answered: its status, and what the file is by its first bytes. */
export const factsOf = async (res, first) => {
  const size = sizeFrom(res);
  return { ok: res.ok, status: res.status, type: res.headers.get('Content-Type') || '', format: sniff(first), size, print: await printOf(size, first) };
};
