import { tidy } from './names.ts';

// Sound people bring themselves: what kind of file it is, and what to call it.

/** The files a browser plays as sound, for a person to read. */
export const SOUND_KINDS = 'mp3, m4a, wav, ogg, opus, aac or flac';

const says = (bytes: Uint8Array, at: number, text: string) =>
  [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0));

/** Where the sound itself starts: a file may have a title and a picture in front of it. */
function start(bytes: Uint8Array): number {
  if (!says(bytes, 0, 'ID3')) return 0;
  // Ten for the head itself, and then what it says in four times seven bits.
  const size = 10 + [6, 7, 8, 9].reduce((all, at) => all * 128 + ((bytes[at] ?? 0) & 127), 0);
  return size < bytes.length ? size : 0;
}

/** What kind of sound a file is, by its first bytes, because its name can say anything. Null: none a browser plays. */
export function soundType(bytes: Uint8Array): string | null {
  const at = start(bytes);
  if (says(bytes, at, 'fLaC')) return 'audio/flac';
  if (says(bytes, at, 'OggS')) return 'audio/ogg';
  if (says(bytes, at, 'RIFF') && says(bytes, at + 8, 'WAVE')) return 'audio/wav';
  if (says(bytes, at + 4, 'ftyp')) return 'audio/mp4';
  const [first = 0, second = 0] = [bytes[at], bytes[at + 1]];
  // Both start each of their frames with ones. The two bits after 0x04 are 00 for aac, and 01 for an mp3.
  if (first === 0xff && (second & 0xf6) === 0xf0) return 'audio/aac';
  if (first === 0xff && (second & 0xe6) === 0xe2 && (second & 0x18) !== 0x08) return 'audio/mpeg';
  return says(bytes, 0, 'ID3') ? 'audio/mpeg' : null;
}

const KIND = /\.(mp3|m4a|m4b|mp4|wav|og[ga]|opus|aac|flac)$/i;
/** What a sound track is called, from the name of its file. */
export const soundName = (file: string): string =>
  tidy(file.replace(KIND, '').replace(/[._]+(?!\s)/g, ' '), 60) || 'Sound track';

const CODES =
  'hin eng tam tel mal kan ben mar guj pan urd asm ori nep sin jpn kor zho yue tha vie ind msa fil spa por fra deu ita ' +
  'nld swe nor dan fin pol ces slk hun ron bul ell ukr rus srp hrv tur ara heb fas';
let names: Map<string, string> | null = null;

/** The language a name mentions, in the three letters that film files use. */
export function languageIn(name: string): string | null {
  if (!names) {
    const english = new Intl.DisplayNames(['en'], { type: 'language' });
    names = new Map(CODES.split(' ').map((code) => [(english.of(code) ?? code).toLowerCase(), code]));
    // What it's called more often than by the standard's name.
    names.set('bengali', 'ben').set('mandarin', 'zho');
  }
  for (const [word] of name.toLowerCase().matchAll(/\p{L}+/gu)) {
    const code = names.get(word);
    if (code) return code;
  }
  return null;
}
