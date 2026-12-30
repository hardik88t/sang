// A film that's all here, as an ordinary file outside Sang.

import { isDone, pieceAt } from '@sang/device-films';
import { t } from '@sang/words';
import { mimeOf } from './wire.ts';
import { folder } from './worker/place.ts';
import { rows } from './worker/rows.ts';

const ENDS: Partial<Record<string, string>> = {
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'video/quicktime': 'mov',
  'video/mp2t': 'ts',
};
/** Long enough for the browser to have read it all, also from a slow disk. */
const DONE_MS = 30 * 60_000;

/** A name every system takes. */
export function fileName(title: string, mime: string): string {
  const end = ENDS[mime] ?? 'mp4';
  // biome-ignore lint/suspicious/noControlCharactersInRegex: those are just what no file may have in its name
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ');
  // A dot at the start hides a file, one at the end is lost on Windows.
  const name = clean
    .replace(/^[ .]+/, '')
    .slice(0, 120)
    .replace(/[ .]+$/, '');
  return `${name || t('Film')}.${end}`;
}

/** The browser copies it from disk to disk: nothing is fetched, and nothing is held in memory. */
export async function toFile(key: string, title: string): Promise<string | null> {
  const row = (await rows.all()).find((one) => one.key === key && isDone(one));
  if (!row?.size) return null;
  const here = await folder(row.id);
  const numbers = Array.from({ length: pieceAt(row.size - 1) + 1 }, (_, n) => `${n}`);
  const pieces = await Promise.all(numbers.map(async (n) => (await here.getFileHandle(n)).getFile()));
  const mime = mimeOf(row.film);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(pieces, { type: mime }));
  link.download = fileName(title, mime);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), DONE_MS);
  return t('“{title}” goes to your browser’s downloads', { title });
}
