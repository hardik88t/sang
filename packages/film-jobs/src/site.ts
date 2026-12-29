import { Fail, messageOf, Trouble } from './failure.ts';
import type { Fetch } from './ports.ts';
import { sure } from './sure.ts';
import type { ZipFilm } from './zip.ts';

/** Where a film's bytes come from. */
export type Source =
  | { kind: 'link'; url: string }
  | { kind: 'drive'; id: string }
  /** A film inside a zip at a link. */
  | { kind: 'entry'; url: string; film: ZipFilm /** Where its own bytes start, once that's known. */; start?: number };

export interface Answer {
  /** It started from the beginning, whatever was asked. */
  whole: boolean;
  /** The film's whole size, 0 when the site didn't say. */
  size: number;
  body: ReadableStream<Uint8Array>;
}

/** Something that hands out the bytes of one file. */
export interface Site {
  /** From `from` to `to` (included), or to the end. Throws Fail or Trouble. */
  ask(from: number, to: number | null, signal: AbortSignal): Promise<Answer>;
}

export interface SiteOptions {
  fetch: Fetch;
  /** Google's Drive API. Without a key no Drive film can be copied. */
  drive?: { api: string; key: string; referer: string };
  /** Plain http and addresses inside a network: only on someone's own computer, or in tests. */
  anywhere?: boolean;
  /** How long to wait for the first answer. */
  answerMs?: number;
}

const BUSY = new Set([408, 425, 429, 500, 502, 503, 504, 520, 522, 524]);

/** The link, when it's one Sang may open. */
export function webAddress(link: string, anywhere = false): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new Fail('link_gone', 'Not a link');
  }
  if (anywhere && /^https?:$/.test(url.protocol)) return url.href;
  if (url.protocol !== 'https:') throw new Fail('not_https');
  const host = url.hostname.toLowerCase();
  const inside =
    host === 'localhost' ||
    /\.(localhost|local|internal|invalid)$/.test(host) ||
    /^[\d.]+$/.test(host) ||
    host.startsWith('[') ||
    !host.includes('.');
  if (inside || url.username || url.password) throw new Fail('link_gone', 'Not a link to a website');
  return url.href;
}

function sizeFrom(res: Response): number {
  const all = /\/(\d+)\s*$/.exec(res.headers.get('Content-Range') ?? '');
  if (all) return Number(all[1]);
  return res.status === 200 && !res.headers.get('Content-Encoding')
    ? Number(res.headers.get('Content-Length')) || 0
    : 0;
}

const drop = (res: Response) => {
  res.body?.cancel().catch(() => {});
};

function whyNot(status: number, drive: boolean): Error {
  if (BUSY.has(status)) return new Trouble('link', `The link answered ${status}`, { busy: true });
  if (drive)
    return status === 403
      ? new Fail('drive_limited', 'Google answered 403')
      : new Fail('drive_closed', `Google answered ${status}`);
  return new Fail('link_gone', `The link answered ${status}`);
}

export function siteOf(source: Source, options: SiteOptions): Site {
  if (source.kind === 'entry') {
    const zip = siteOf({ kind: 'link', url: source.url }, options);
    const { packed: length } = source.film;
    if (source.start === undefined) throw new Error('Find where the film starts first');
    const { start: first } = source;
    return {
      async ask(from, to, signal) {
        const last = Math.min(length - 1, to ?? length - 1);
        const { whole, body } = await zip.ask(first + from, first + last, signal);
        if (whole) {
          body.cancel().catch(() => {});
          throw new Fail('link_whole_only');
        }
        return { whole: false, size: length, body };
      },
    };
  }

  const drive = source.kind === 'drive';
  if (drive && !options.drive) throw new Fail('drive_closed', 'No Drive key here');
  const url = drive
    ? `${sure(options.drive).api}/files/${encodeURIComponent(source.id)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(sure(options.drive).key)}`
    : webAddress(source.url, options.anywhere);
  const headers: Record<string, string> = {
    'Accept-Encoding': 'identity',
    ...(drive ? { Referer: sure(options.drive).referer } : {}),
  };

  return {
    async ask(from, to, signal) {
      const cut = new AbortController();
      const over = () => cut.abort();
      signal.addEventListener('abort', over);
      const timer = setTimeout(over, options.answerMs ?? 30_000);
      let res: Response;
      try {
        res = await options.fetch(url, {
          headers: { ...headers, Range: `bytes=${from}-${to ?? ''}` },
          redirect: 'follow',
          signal: cut.signal,
        });
      } catch (err) {
        throw new Trouble('link', signal.aborted ? 'Stopped' : `Couldn’t reach the link (${messageOf(err)})`);
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok || !res.body) {
        drop(res);
        signal.removeEventListener('abort', over);
        // Not even its first byte is there to send.
        throw res.ok || (res.status === 416 && from === 0) ? new Fail('empty') : whyNot(res.status, drive);
      }
      const whole = res.status !== 206;
      const start = /^bytes (\d+)-/.exec(res.headers.get('Content-Range') ?? '')?.[1];
      // It can't start partway. With an end asked for, its whole body would be no use.
      if ((whole && to !== null) || (!whole && start !== undefined && Number(start) !== from)) {
        drop(res);
        signal.removeEventListener('abort', over);
        throw new Fail('link_whole_only');
      }
      return { whole, size: sizeFrom(res), body: res.body };
    },
  };
}
