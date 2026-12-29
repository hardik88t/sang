// Google Drive, as far as Sang uses it: what a file is, what a folder holds, the film itself and
// its picture. It refuses what the real one refuses, with the same words.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { Internet } from './internet.ts';
import { OPEN_TO_ALL, serve } from './serve.ts';

const FOLDER = 'application/vnd.google-apps.folder';

interface Item {
  id: string;
  name: string;
  mimeType: string;
  parent?: string;
  file?: string;
  seconds?: number;
}

export class Drive {
  /** The only key it takes, and the only site it takes it from: the live key is limited the same way. */
  readonly key = 'drive-key-of-the-tests';
  readonly #from: string;
  readonly #items = new Map<string, Item>();
  /** Files over their downloads for today. */
  readonly #tired = new Set<string>();

  constructor(internet: Internet, sang: string) {
    this.#from = `https://${sang}/`;
    internet.site('www.googleapis.com', (request) => this.#api(request));
    internet.site('drive.google.com', () => new Response(PICTURE, { headers: { 'Content-Type': 'image/svg+xml' } }));
  }

  /** Puts a folder there, shared with anyone who has the link. */
  folder(name: string, parent?: string): string {
    return this.#put({ name, mimeType: FOLDER, parent });
  }

  /** Puts a film there. Gives its id. */
  film(name: string, film: { file: string; seconds: number }, parent?: string, mimeType = 'video/mp4'): string {
    return this.#put({ name, mimeType, parent, ...film });
  }

  link(id: string): string {
    return this.#items.get(id)?.mimeType === FOLDER
      ? `https://drive.google.com/drive/folders/${id}?usp=sharing`
      : `https://drive.google.com/file/d/${id}/view?usp=sharing`;
  }

  /** From now on Google says too many people downloaded this one today. */
  tire(id: string): void {
    this.#tired.add(id);
  }

  /** The owner stopped sharing it. */
  remove(id: string): void {
    this.#items.delete(id);
  }

  #put(item: Omit<Item, 'id'>): string {
    const id = `1${createHash('sha256').update(`${item.parent}/${item.name}`).digest('base64url').slice(0, 32)}`;
    this.#items.set(id, { id, ...item });
    return id;
  }

  #api(request: Request): Response {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: OPEN_TO_ALL });
    const { pathname, searchParams } = new URL(request.url);
    if (searchParams.get('key') !== this.key)
      return refusal(400, 'badRequest', 'API key not valid. Please pass a valid API key.');
    const referer = request.headers.get('referer') ?? '';
    if (!referer.startsWith(this.#from))
      return refusal(403, 'forbidden', `Requests from referer ${referer || '<empty>'} are blocked.`);

    const [, id] = /^\/drive\/v3\/files(?:\/([\w-]+))?$/.exec(pathname) ?? [];
    const wanted = searchParams.get('fields') ?? 'kind,id,name,mimeType';
    if (!id) {
      const [, parent] = /^'([\w-]+)' in parents/.exec(searchParams.get('q') ?? '') ?? [];
      const inside = [...this.#items.values()].filter((item) => item.parent === parent);
      return Response.json(pick({ files: inside.map(about) }, wanted), { headers: OPEN_TO_ALL });
    }
    const item = this.#items.get(id);
    if (!item) return refusal(404, 'notFound', `File not found: ${id}.`);
    if (searchParams.get('alt') !== 'media') return Response.json(pick(about(item), wanted), { headers: OPEN_TO_ALL });
    if (this.#tired.has(id))
      return refusal(403, 'downloadQuotaExceeded', 'The download quota for this file has been exceeded.');
    if (!item.file) return refusal(403, 'fileNotDownloadable', 'Only files with binary content can be downloaded.');
    return serve(request, item.file, item.mimeType);
  }
}

function about(item: Item): Record<string, unknown> {
  const { id, name, mimeType, file, seconds } = item;
  if (!file) return { id, name, mimeType };
  return {
    id,
    name,
    mimeType,
    size: String(fs.statSync(file).size),
    md5Checksum: createHash('md5').update(file).digest('hex'),
    modifiedTime: '2026-01-02T03:04:05.000Z',
    videoMediaMetadata: { width: 640, height: 360, durationMillis: String((seconds ?? 0) * 1000) },
  };
}

/** Only the fields asked for, as Google does: one that was forgotten is missing here as well. */
function pick(from: unknown, fields: string): unknown {
  if (Array.isArray(from)) return from.map((one) => pick(one, fields));
  if (typeof from !== 'object' || from === null) return from;
  const wanted = [...fields.matchAll(/(\w+)(?:\(((?:[^()]|\([^()]*\))*)\))?/g)];
  return Object.fromEntries(
    wanted.flatMap(([, name, inside]) => {
      const value = (from as Record<string, unknown>)[name ?? ''];
      return value === undefined ? [] : [[name, inside ? pick(value, inside) : value]];
    }),
  );
}

function refusal(code: number, reason: string, message: string): Response {
  const status = code === 404 ? 'NOT_FOUND' : code === 400 ? 'INVALID_ARGUMENT' : 'PERMISSION_DENIED';
  return Response.json(
    { error: { code, message, errors: [{ message, domain: 'global', reason }], status } },
    { status: code, headers: OPEN_TO_ALL },
  );
}

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#345"/></svg>';
