// Posters, captions and sound that were kept with a film, for when there's no connection.
import { extraAt } from '@/features/downloads/worker/place.ts';

/** `bytes=5-9` or `bytes=5-`. Null for anything else. */
export function rangeOf(header: string | null): { from: number; to: number | null } | null {
  const [, from, last] = /^bytes=(\d+)-(\d*)$/.exec(header ?? '') ?? [];
  return from === undefined ? null : { from: Number(from), to: last ? Number(last) + 1 : null };
}

/** A part of a file, as a server would send it. */
export const partial = (
  body: BodyInit,
  { from, to, size, mime }: Record<'from' | 'to' | 'size', number> & { mime: string },
) =>
  new Response(body, {
    status: 206,
    headers: {
      'content-type': mime,
      'content-length': String(to - from),
      'content-range': `bytes ${from}-${to - 1}/${size}`,
      'accept-ranges': 'bytes',
    },
  });

export async function orKept(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch (error) {
    const kept = await caches.match(extraAt(request.url));
    if (!kept) throw error;
    const range = rangeOf(request.headers.get('range'));
    if (!range) return kept;
    const all = await kept.blob();
    const to = Math.min(range.to ?? all.size, all.size);
    return partial(all.slice(range.from, to), { from: range.from, to, size: all.size, mime: all.type });
  }
}
