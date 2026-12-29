import { Fail, type Format, openLink, printOf, sniff, Taker, webAddress } from '@sang/film-jobs';
import { type Fetch, Problem } from './ask.ts';
import { nameOfLink } from './names.ts';

const LOOK_AT = 64 * 1024;

export interface LinkFilm {
  title: string;
  /** Null when Sang couldn't tell, but the site says it's a video. */
  format: Format | null;
  isStream: boolean;
  size: number;
  /** The same for the same file, by whatever link. */
  print: string | null;
  /** It sends any part of the file, which seeking and saving need. */
  parts: boolean;
}

/** An address Sang may open and a browser on a secure page can play. */
export function playableLink(link: string): string {
  try {
    return webAddress(link);
  } catch {
    throw new Problem('wrong', 'Only https links can play here.');
  }
}

export const looksLikeStream = (link: string): boolean => /\.m3u8(\?|$)/i.test(link);

/** It's a zip after all, though its link doesn't say so: something to follow. */
export class IsZip extends Problem {
  constructor() {
    super('wrong', 'That’s a zip, not a video');
  }
}

const no = (kind: Problem['kind'], text: string) => new Problem(kind, text, { maybe: true });

/** Opens a link and says what it is, going by its first bytes: names and types are often wrong. */
export async function linkFilm(link: string, fetch: Fetch): Promise<LinkFilm> {
  let opened: Awaited<ReturnType<typeof openLink>>;
  try {
    opened = await openLink(fetch, playableLink(link), {
      headers: { Range: `bytes=0-${LOOK_AT - 1}`, 'Accept-Encoding': 'identity' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error instanceof Problem) throw error;
    // It leads to a place that Sang doesn't open, and neither does a browser.
    if (error instanceof Fail) throw new Problem('wrong', 'That link leads somewhere Sang can’t open.');
    throw no('gone', 'Couldn’t reach that link.');
  }
  const { res, url } = opened;
  const { status } = res;
  if (!res.ok || !res.body) {
    res.body?.cancel().catch(() => {});
    if (status === 401 || status === 403)
      throw no('gone', 'That link refused (it may have expired, or need the site’s cookies).');
    if (status === 429) throw no('busy', 'That link is asked for too often right now. Try again in a while.');
    if (status === 404 || status === 410)
      throw no('gone', 'Nothing is at that link any more. Check it, or ask for a new one.');
    throw no('gone', 'That link’s site has a problem right now. Try again in a while.');
  }
  const taker = new Taker(res.body, 10_000);
  const first = await taker.take(LOOK_AT).catch(() => new Uint8Array());
  taker.stop();
  const type = res.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  const format = sniff(first);
  if (format === 'page' || (!format && type === 'text/html'))
    throw no('gone', 'That’s a web page, not a video. Copy the video’s own link.');
  const isStream = format === 'hls' || /mpegurl/i.test(type) || (!format && looksLikeStream(url));
  if (format === 'zip') throw new IsZip();
  if (!isStream && !format && !type.startsWith('video/') && type !== 'application/octet-stream')
    throw no('wrong', `That link isn’t a video (${type || 'unknown type'}).`);
  const size = isStream ? 0 : sizeOf(res);
  return {
    title: nameOfLink(link),
    format: isStream ? 'hls' : format,
    isStream,
    size,
    print: isStream ? null : await printOf(size, first),
    parts: status === 206,
  };
}

function sizeOf(res: Response): number {
  const range = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1];
  return Number(range ?? (res.status === 200 ? res.headers.get('content-length') : 0)) || 0;
}
