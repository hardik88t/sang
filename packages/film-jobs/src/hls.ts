// A stream in pieces (HLS, .m3u8): which pieces make the film. The pieces go into
// the bucket one after another, as one file that carries on after a restart like
// any other, so the converter never has to reach the stream's site.

import { Fail } from './failure.ts';
import { sure } from './sure.ts';

export interface Piece {
  url: string;
  /** Only this much of it. */
  range: { from: number; size: number } | null;
  key: { url: string; iv: string } | null;
  seconds: number;
}

/** Pieces that belong to one file: what comes first in it (`head`) sets how the rest is read. */
export interface Run {
  head: Piece | null;
  pieces: Piece[];
}

export interface StreamTrack {
  runs: Run[];
  language: string | null;
  title: string | null;
  url: string;
}

export interface Choice {
  picture: string;
  sound: { url: string; language: string | null; title: string | null }[];
  height: number;
}

const attributes = (line: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [, name, quoted, plain] of line
    .slice(line.indexOf(':') + 1)
    .matchAll(/([A-Z0-9-]+)=(?:"([^"]*)"|([^,]*))/g))
    out[sure(name)] = quoted ?? plain ?? '';
  return out;
};

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
const locked = (a: Record<string, string>) =>
  a.METHOD === 'SAMPLE-AES' || a.METHOD === 'SAMPLE-AES-CTR' || (Boolean(a.KEYFORMAT) && a.KEYFORMAT !== 'identity');

/** A list of the sizes a stream comes in: the best one, with the sound that goes with it. Null for a list of pieces. */
export function bestOf(text: string, base: string): Choice | null {
  const all = lines(text);
  if (!all[0]?.startsWith('#EXTM3U')) throw new Fail('not_video');
  const offers: { url: string; height: number; rate: number; plays: boolean; audio: string | undefined }[] = [];
  const media: Record<string, string>[] = [];
  all.forEach((line, i) => {
    if (line.startsWith('#EXT-X-SESSION-KEY') && locked(attributes(line))) throw new Fail('stream_locked');
    if (line.startsWith('#EXT-X-MEDIA:')) media.push(attributes(line));
    if (!line.startsWith('#EXT-X-STREAM-INF:')) return;
    const a = attributes(line);
    const url = all.slice(i + 1).find((l) => !l.startsWith('#'));
    if (!url) return;
    const codecs = a.CODECS?.split(',').map((c) => sure(c.trim().split('.')[0]).toLowerCase()) ?? [];
    // A size with sound only has no picture to choose it for.
    if (codecs.length && !codecs.some((c) => /^(avc|hvc|hev|av0|vp0|vp9|vp8|dvh)/.test(c))) return;
    offers.push({
      url: new URL(url, base).href,
      height: Number(a.RESOLUTION?.split('x')[1]) || 0,
      rate: Number(a.BANDWIDTH) || 0,
      plays: !codecs.some((c) => c.startsWith('dvh')),
      audio: a.AUDIO,
    });
  });
  if (!offers.length) {
    if (all.some((l) => l.startsWith('#EXTINF') || l.startsWith('#EXT-X-TARGETDURATION'))) return null;
    throw new Fail('not_video');
  }
  const [best] = offers.sort((a, b) => Number(b.plays) - Number(a.plays) || b.height - a.height || b.rate - a.rate);
  return {
    picture: sure(best).url,
    height: sure(best).height,
    // Without an address of its own, the sound is in with the picture.
    sound: media
      .filter((m) => m.TYPE === 'AUDIO' && m['GROUP-ID'] === sure(best).audio && m.URI)
      .sort((a, b) => Number(b.DEFAULT === 'YES') - Number(a.DEFAULT === 'YES'))
      .map((m) => ({ url: new URL(sure(m.URI), base).href, language: m.LANGUAGE || null, title: m.NAME || null })),
  };
}

/** Every piece of one track. Refuses a stream that has no end, or is locked to its own player. */
export function piecesOf(text: string, base: string): Run[] {
  const all = lines(text);
  if (!all[0]?.startsWith('#EXTM3U')) throw new Fail('not_video');
  if (!all.includes('#EXT-X-ENDLIST')) throw new Fail('stream_live');
  const runs: Run[] = [];
  let run: Run | null = null;
  let key: { url: string; iv: string | undefined } | null = null;
  let number = 0;
  let seconds = 0;
  let range: { size: number; from: number | undefined } | null = null;
  const ends = new Map<string, number>(); // where the last range of a file ended
  const rangeFrom = (text_: string) => {
    const [size, from] = text_.split('@').map(Number);
    return { size: sure(size), from: Number.isFinite(from) ? from : undefined };
  };
  const place = (url: string, r: typeof range): Piece['range'] => {
    if (!r) return null;
    const from = r.from ?? ends.get(url) ?? 0;
    ends.set(url, from + r.size);
    return { from, size: r.size };
  };
  for (const line of all) {
    if (line.startsWith('#EXT-X-KEY:')) {
      const a = attributes(line);
      if (locked(a)) throw new Fail('stream_locked');
      if (a.METHOD === 'NONE') key = null;
      else if (a.METHOD === 'AES-128' && a.URI)
        key = { url: new URL(a.URI, base).href, iv: a.IV?.replace(/^0x/i, '').padStart(32, '0').toLowerCase() };
      else throw new Fail('stream_locked');
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const a = attributes(line);
      const url = new URL(a.URI ?? '', base).href;
      const head: Piece = {
        url,
        range: place(url, a.BYTERANGE ? rangeFrom(a.BYTERANGE) : null),
        key: key?.iv ? { url: key.url, iv: key.iv } : null,
        seconds: 0,
      };
      // Often said again after an advert, though nothing changed.
      if (run?.head && run.head.url === head.url && run.head.range?.from === head.range?.from) continue;
      run = { head, pieces: [] };
      runs.push(run);
    } else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) number = Number(line.split(':')[1]) || 0;
    else if (line.startsWith('#EXTINF:')) seconds = parseFloat(line.slice(8)) || 0;
    else if (line.startsWith('#EXT-X-BYTERANGE:')) range = rangeFrom(line.slice(17));
    else if (!line.startsWith('#')) {
      const url = new URL(line, base).href;
      if (!run) {
        run = { head: null, pieces: [] };
        runs.push(run);
      }
      run.pieces.push({
        url,
        range: place(url, range),
        key: key && { url: key.url, iv: key.iv ?? number.toString(16).padStart(32, '0') },
        seconds,
      });
      number++;
      range = null;
    }
  }
  const kept = runs.filter((r) => r.pieces.length);
  if (!kept.length) throw new Fail('stream_holes');
  return kept;
}

/** Some sites dress a piece up as a picture: a PNG's first bytes, then the film. */
export function undress(bytes: Uint8Array): Uint8Array {
  if (bytes[0] === 0x47 || bytes.length < 189 * 3) return bytes;
  if (/^[a-z]{4}$/.test(String.fromCharCode(...bytes.subarray(4, 8)))) return bytes; // ftyp, styp, moof
  const end = Math.min(65_536, bytes.length - 188 * 2);
  for (let i = 1; i < end; i++) {
    if (bytes[i] === 0x47 && bytes[i + 188] === 0x47 && bytes[i + 376] === 0x47) return bytes.subarray(i);
  }
  return bytes;
}

export async function unlock(bytes: Uint8Array, key: Uint8Array, iv: string): Promise<Uint8Array> {
  const use = await crypto.subtle.importKey('raw', key as Uint8Array<ArrayBuffer>, 'AES-CBC', false, ['decrypt']);
  const start = Uint8Array.from(sure(iv.match(/../g)), (x) => parseInt(x, 16));
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-CBC', iv: start }, use, bytes as Uint8Array<ArrayBuffer>),
    );
  } catch {
    throw new Fail('stream_locked', 'A piece didn’t open with its key');
  }
}
