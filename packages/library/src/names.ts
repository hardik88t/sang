/** Fits on one line: no line breaks or odd spaces, cut at `most`. */
export const tidy = (text: string, most: number): string =>
  text
    // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what goes
    .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
    .trim()
    .slice(0, most)
    .trim();

const KIND = /\.(zip|mp4|m4v|webm|mov|mkv|avi|ogv|ts|m2ts|mpg|mpeg|wmv|flv|m3u8?)$/i;
/** A file's name without what kind of file it is. */
export const withoutKind = (name: string): string => name.replace(KIND, '');

/** What releases put after a film's name, from its size on. */
const CLUTTER =
  /[\s([-]*\b(?:2160p|1080p|720p|480p|x26[45]|h[. ]?26[45]|hevc|web-?dl|webrip|blu-?ray|brrip|aac|ac3|dts|10bit|hdr)\b.*/i;
/** What to call a film, from the name of its file. A dot before a space was typed, as in "Mr. Nobody". */
export function filmName(file: string): string {
  const words = tidy(withoutKind(file).replace(/[._]+(?!\s)/g, ' '), 200);
  return words.replace(CLUTTER, '') || words;
}

/** A name for a plain link: its file's, else its site's. */
export function nameOfLink(link: string): string {
  try {
    const u = new URL(link);
    let last = u.pathname.split('/').filter(Boolean).pop() ?? '';
    try {
      last = decodeURIComponent(last);
    } catch {
      // as it is, then
    }
    const name = tidy(withoutKind(last).replace(/[._]+/g, ' '), 120);
    return name && !/^(index|master|playlist|video|stream)$/i.test(name) ? name : u.host;
  } catch {
    return 'Video link';
  }
}

/** Episode 2 before episode 10, and a folder's own videos before those in its folders. */
export function byPath(a: string, b: string): number {
  const [x, y] = [a.split('/'), b.split('/')];
  for (let i = 0; ; i++) {
    const [p, q] = [x[i], y[i]];
    if (p === undefined || q === undefined) return x.length - y.length;
    const [lastP, lastQ] = [i === x.length - 1, i === y.length - 1];
    if (lastP !== lastQ) return lastP ? -1 : 1;
    const order = p.localeCompare(q, 'en', { numeric: true, sensitivity: 'base' });
    if (order) return order;
  }
}
