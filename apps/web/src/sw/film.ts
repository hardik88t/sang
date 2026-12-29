// Answers the player. Whole pieces come from this device at once. For the rest, the worker of a page that's open is
// asked: it saves what it fetches. When nobody answers, the film comes from its own site, so it always plays.
import { PIECE, pieceAt, pieceEnd, pieceStart } from '@sang/device-films';
import { addressOf } from '@/features/downloads/sites.ts';
import { mimeOf, type ReadAnswer, type ReadAsk, type ReadMore } from '@/features/downloads/wire.ts';
import { folder } from '@/features/downloads/worker/folders.ts';
import { type FilmRow, rows } from '@/features/downloads/worker/rows.ts';
import { partial, rangeOf } from './extras.ts';

declare const self: ServiceWorkerGlobalScope;

/** How long a page has to say whether it has the film, and how long it may be quiet after that. */
const ANSWER_MS = 1000;
const QUIET_MS = 5000;
/** Nobody answered: a page that sleeps. Not asked again for so long, since each time costs a second. */
const LEAVE_MS = 20_000;
/** What comes by way of a page comes in short answers: a page can close in the middle of one. */
const MOST = 2 * 1024 * 1024;

interface Asked {
  key: string;
  version: string;
  room: string | null;
  from: number;
  to: number | null;
}

export async function film(request: Request): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  const [key = '', version = ''] = pathname.split('/').slice(2).map(decodeURIComponent);
  const { from, to } = rangeOf(request.headers.get('range')) ?? { from: 0, to: null };
  const asked: Asked = { key, version, room: searchParams.get('room'), from, to };
  return (await fromHere(asked)) ?? (await fromPage(asked)) ?? (await fromSite(asked));
}

// ---------- What's here ----------

type Kept = Pick<FilmRow, 'id' | 'key' | 'version'> & { size: number; mime: string };
let last: Kept | null = null;

async function keptOf({ key, version }: Asked): Promise<Kept | null> {
  if (last?.key === key && last.version === version) return last;
  const row = (await rows.all().catch(() => [])).find((one) => one.key === key && one.version === version);
  if (!row?.size) return null;
  const { id, size } = row;
  last = { id, key, version, size, mime: mimeOf(row.film) };
  return last;
}

async function fromHere(asked: Asked): Promise<Response | null> {
  const kept = await keptOf(asked);
  if (!kept) return null;
  const { size, mime } = kept;
  const { from } = asked;
  if (from >= size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const piece = pieceAt(from);
  try {
    const file = await (await (await folder(kept.id)).getFileHandle(`${piece}`)).getFile();
    const to = Math.min(asked.to ?? size, pieceEnd(piece, size));
    if (file.size !== Math.min(PIECE, size - pieceStart(piece))) return null;
    return partial(file.slice(from - pieceStart(piece), to - pieceStart(piece)), { from, to, size, mime });
  } catch {
    // Not whole yet, or the film was deleted.
    last = null;
    return null;
  }
}

// ---------- What's coming ----------

let nobodyUntil = 0;

/** Every page is asked: only one of them has the worker that saves films. */
async function fromPage(asked: Asked): Promise<Response | null> {
  if (Date.now() < nobodyUntil) return null;
  const pages = await self.clients.matchAll({ type: 'window' });
  const { key, version, from } = asked;
  const to = Math.min(asked.to ?? Number.POSITIVE_INFINITY, from + MOST);
  const ports: MessagePort[] = [];
  const found = await new Promise<{ port: MessagePort; size: number; mime: string } | null>((resolve) => {
    let left = pages.length;
    if (!left) return resolve(null);
    const none = () => {
      if (--left > 0) return;
      clearTimeout(late);
      resolve(null);
    };
    const late = setTimeout(() => {
      nobodyUntil = Date.now() + LEAVE_MS;
      resolve(null);
    }, ANSWER_MS);
    for (const page of pages) {
      const { port1, port2 } = new MessageChannel();
      ports.push(port1);
      port1.onmessage = ({ data }: MessageEvent<ReadAnswer>) => {
        if (typeof data !== 'object' || !('size' in data)) return none();
        clearTimeout(late);
        resolve({ port: port1, ...data });
      };
      page.postMessage({ read: { key, version, from, to } } satisfies ReadAsk, [port2]);
    }
  });
  for (const port of ports) if (port !== found?.port) leave(port);
  if (!found) return null;
  const { port, size, mime } = found;
  const end = Math.min(to, size);
  const page = listen(port, from);
  const start = await page.next();
  // Nothing of it can come from here: one long answer of the site then, not many short ones.
  if (typeof start === 'object' && 'pass' in start && start.pass === from) {
    leave(port);
    return null;
  }
  return partial(bodyFrom(page, start, { ...asked, to: end }), { from, to: end, size, mime });
}

/** A page that was slow may still answer: told to stop, it doesn't keep the film open for nobody. */
function leave(port: MessagePort) {
  port.postMessage('stop' satisfies ReadMore);
  port.close();
}

interface Page {
  port: MessagePort;
  /** What it says next. `pass` when it's quiet for too long. */
  next(): Promise<Exclude<ReadAnswer, 'wait'>>;
  /** Up to where the bytes came. */
  at: number;
}

function listen(port: MessagePort, from: number): Page {
  const waiting: ReadAnswer[] = [];
  let heard = () => {};
  port.onmessage = ({ data }: MessageEvent<ReadAnswer>) => {
    waiting.push(data);
    heard();
  };
  const page: Page = {
    port,
    at: from,
    async next() {
      for (;;) {
        const answer = waiting.shift();
        if (answer && answer !== 'wait') return answer;
        if (answer) continue;
        const isQuiet = await new Promise<boolean>((resolve) => {
          const late = setTimeout(() => resolve(true), QUIET_MS);
          heard = () => {
            clearTimeout(late);
            resolve(false);
          };
        });
        if (isQuiet) return { pass: page.at };
      }
    },
  };
  return page;
}

/** The bytes as the page's worker hands them over. What it can't, or doesn't in time, comes from the film's site. */
function bodyFrom(page: Page, start: ReadAnswer, asked: Asked & { to: number }): ReadableStream<Uint8Array> {
  let first: ReadAnswer | null = start;
  let site: ReadableStreamDefaultReader<Uint8Array> | null = null;
  return new ReadableStream({
    async pull(out) {
      if (page.at >= asked.to) {
        leave(page.port);
        return out.close();
      }
      if (!site) {
        const answer = first ?? (await page.next());
        first = null;
        if (answer instanceof Uint8Array) {
          page.at += answer.length;
          page.port.postMessage('more' satisfies ReadMore);
          return out.enqueue(answer);
        }
        leave(page.port);
        const rest = await fromSite({ ...asked, from: page.at });
        if (!rest.body || rest.status !== 206) throw new Error('This film can’t be reached');
        site = rest.body.getReader();
      }
      const { value } = await site.read();
      if (!value) throw new Error('The film’s site stopped');
      const bytes = value.subarray(0, asked.to - page.at);
      page.at += bytes.length;
      out.enqueue(bytes);
    },
    cancel() {
      leave(page.port);
      void site?.cancel();
    },
  });
}

// ---------- From its site ----------

const addresses = new Map<string, string>();

async function fromSite(asked: Asked): Promise<Response> {
  const { key, version, from, to } = asked;
  const name = `${key} ${version}`;
  const get = async (url: string) =>
    fetch(url, { headers: { range: `bytes=${from}-${to === null ? '' : to - 1}` }, cache: 'no-store' });
  const known = addresses.get(name);
  let answer = known ? await get(known) : null;
  if (!answer || [401, 403, 404, 410].includes(answer.status)) {
    const url = await addressOf(asked);
    addresses.set(name, url);
    answer = await get(url);
  }
  if (answer.status !== 206 && !(answer.status === 200 && from === 0)) return answer;
  // Google doesn't let a page see the range it sends. To the end of the film, the length says as much.
  const range = /^bytes \d+-(\d+)\/(\d+)$/.exec(answer.headers.get('content-range') ?? '');
  const length = Number(answer.headers.get('content-length'));
  const size = range ? Number(range[2]) : to === null && length ? from + length : (last?.key === key && last.size) || 0;
  if (!size || !answer.body) return answer;
  const mime = answer.headers.get('content-type') ?? 'video/mp4';
  return partial(answer.body, { from, to: range ? Number(range[1]) + 1 : (to ?? size), size, mime });
}
