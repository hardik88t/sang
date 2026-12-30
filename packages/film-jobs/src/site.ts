import { Fail, messageOf, Trouble } from './failure.ts';
import { openLink } from './link.ts';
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

/** A site behind a cache now and then sends the whole file where a part was asked for, and only the part the next time. */
const ASKS = 3;
/** It says that it sends parts, whatever it sent this time. */
export const promisesParts = (res: Response): boolean => /\bbytes\b/i.test(res.headers.get('Accept-Ranges') ?? '');

const BUSY = new Set([408, 425, 429, 500, 502, 503, 504, 520, 522, 524]);

function sizeFrom(res: Response): number {
  const all = /\/(\d+)\s*$/.exec(res.headers.get('Content-Range') ?? '');
  if (all) return Number(all[1]);
  return res.status === 200 && !res.headers.get('Content-Encoding')
    ? Number(res.headers.get('Content-Length')) || 0
    : 0;
}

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
        const { body } = await zip.ask(first + from, first + last, signal);
        return { whole: false, size: length, body };
      },
    };
  }

  const drive = source.kind === 'drive';
  if (drive && !options.drive) throw new Fail('drive_closed', 'No Drive key here');
  const request = async (init: { headers: Record<string, string>; signal: AbortSignal }): Promise<Response> => {
    if (source.kind === 'link')
      return (await openLink(options.fetch, source.url, { ...init, anywhere: options.anywhere ?? false })).res;
    const { api, key, referer } = sure(options.drive);
    return options.fetch(
      `${api}/files/${encodeURIComponent(source.id)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key)}`,
      { ...init, headers: { ...init.headers, Referer: referer }, redirect: 'follow' },
    );
  };

  /** What the site answers. `drop`: when it's of no use. */
  const open = async (from: number, to: number | null, signal: AbortSignal) => {
    const cut = new AbortController();
    const over = () => cut.abort();
    signal.addEventListener('abort', over);
    const timer = setTimeout(over, options.answerMs ?? 30_000);
    let res: Response;
    try {
      res = await request({
        headers: { 'Accept-Encoding': 'identity', Range: `bytes=${from}-${to ?? ''}` },
        signal: cut.signal,
      });
    } catch (err) {
      if (err instanceof Fail) throw err;
      throw new Trouble('link', signal.aborted ? 'Stopped' : `Couldn’t reach the link (${messageOf(err)})`);
    } finally {
      clearTimeout(timer);
    }
    const drop = () => {
      res.body?.cancel().catch(() => {});
      signal.removeEventListener('abort', over);
    };
    if (!res.ok || !res.body) {
      drop();
      // Not even its first byte is there to send.
      throw res.ok || (res.status === 416 && from === 0) ? new Fail('empty') : whyNot(res.status, drive);
    }
    return { res, body: res.body, drop };
  };

  return {
    async ask(from, to, signal) {
      for (let asked = 1; ; asked++) {
        const { res, body, drop } = await open(from, to, signal);
        const whole = res.status !== 206;
        const answer = { whole, size: sizeFrom(res), body };
        if (!whole) {
          const start = /^bytes (\d+)-/.exec(res.headers.get('Content-Range') ?? '')?.[1];
          if (start === undefined || Number(start) === from) return answer;
          drop();
          throw new Fail('link_whole_only');
        }
        if (from === 0 && to === null) return answer;
        const promised = promisesParts(res);
        if (!promised || asked === ASKS) {
          // Whoever wants the rest can read past what comes before it. With an end asked for, all of it is no use.
          if (to === null) return answer;
          drop();
          throw promised
            ? new Trouble('link', 'It sent the whole file, not the part', { busy: true })
            : new Fail('link_whole_only');
        }
        drop();
      }
    },
  };
}
