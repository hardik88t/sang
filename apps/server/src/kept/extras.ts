import type { Captions } from '@sang/film-jobs';
import type { PlayableFilm } from '@sang/protocol';
import type { KeptFile } from './files.ts';

// What came with a kept film and isn't in its file: its captions, which no browser reads out of an MP4, and a picture.

/** `poster`, or the number of one of its captions. */
export type Extra = 'poster' | number;

const NAMES = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

/** Files say `eng`, the web says `en`. */
function languageOf(code: string | null): string | null {
  try {
    return (code && Intl.getCanonicalLocales(code)[0]) || null;
  } catch {
    return null;
  }
}

/** What people pick them by. Whoever made the file may have called them anything, or nothing. */
export function labelOf({ language, title }: Pick<Captions, 'language' | 'title'>, n: number): string {
  const tag = languageOf(language);
  const name = tag ? NAMES.of(tag) : undefined;
  if (!title) return name ?? `Captions ${n + 1}`;
  return !name || title.toLowerCase().includes(name.toLowerCase()) ? title : `${name}, ${title}`;
}

export const captionsOf = (
  kept: KeptFile,
  address: (extra: Extra) => Promise<string>,
): Promise<PlayableFilm['captions']> =>
  Promise.all(
    (kept.captions ?? []).map(async (one, n) => ({
      id: String(n),
      label: labelOf(one, n),
      language: languageOf(one.language),
      url: await address(n),
      forced: one.forced,
      chosen: one.isDefault,
    })),
  );

/** One of them, whole: they're small. Null when there is no such thing. */
export async function sendExtra(bucket: R2Bucket, kept: KeptFile, extra: Extra): Promise<Response | null> {
  const key = extra === 'poster' ? kept.poster : kept.captions?.[extra]?.key;
  const object = key ? await bucket.get(key) : null;
  if (!object) return null;
  return new Response(object.body, {
    headers: {
      'content-type': extra === 'poster' ? 'image/jpeg' : 'text/vtt; charset=utf-8',
      'content-length': String(object.size),
      'cache-control': 'private, max-age=3600',
      'access-control-allow-origin': '*',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    },
  });
}
