import { vi } from 'vitest';

const FOLDER = 'application/vnd.google-apps.folder';
export const driveId = (name: string) => `drive-${name.replaceAll(' ', '_')}-${'x'.repeat(24)}`.slice(0, 28);
export const youTubeId = (name: string) => `${name}___________`.slice(0, 11);
export const driveLink = (name: string) => `https://drive.google.com/file/d/${driveId(name)}/view`;
export const folderLink = (name: string) => `https://drive.google.com/drive/folders/${driveId(name)}`;
export const youTubeLink = (name: string) => `https://youtu.be/${youTubeId(name)}`;

const mp4 = new Uint8Array(4096);
mp4.set([0, 0, 0, 24, ...new TextEncoder().encode('ftypisom')]);

/** Google Drive, YouTube and a few sites, as the server finds them. Nothing in a test leaves the machine. */
export class Internet {
  /** Drive's files by name: their size, or false when they aren't shared. */
  files = new Map<string, number | false>();
  /** Drive's folders by name, and the names of the files in them. */
  folders = new Map<string, string[] | false>();
  lists = new Map<string, string[]>();
  links = new Map<string, number>();
  /** Whole files at a link, or on Drive by name, which any part can be asked of. */
  zips = new Map<string, Uint8Array<ArrayBuffer>>();
  /** From this byte on, the file at this link isn't sent any more. */
  stops = new Map<string, number>();
  /** How often the site of this link still sends all of it, whatever is asked, though it says that it sends parts. */
  moods = new Map<string, number>();
  /** Links that open a single time, and then send all of the file in one go. */
  once = new Map<string, Once>();
  /** Links that never answer. */
  silent = new Set<string>();
  asked: string[] = [];
  /** What was asked of whole files: which link, and from which byte. */
  parts: { link: string; from: number }[] = [];

  constructor() {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      this.asked.push(url.href);
      if (this.silent.has(url.href))
        await new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(new Error('cut'))));
      return this.#answer(url, new Headers(init?.headers));
    });
  }

  #answer(url: URL, headers: Headers): Response {
    if (url.host === 'www.googleapis.com') {
      if (headers.get('referer') !== 'https://sang.test/') return Response.json({}, { status: 403 });
      const file = url.searchParams.has('alt') && [...this.zips].find(([name]) => url.pathname.endsWith(driveId(name)));
      return file ? part(file[1], headers.get('range')) : this.#drive(url);
    }
    if (url.pathname === '/oembed') {
      const id = new URL(url.searchParams.get('url') ?? '').searchParams.get('v') ?? '';
      return id.startsWith('gone') ? Response.json({}, { status: 404 }) : Response.json({ title: `Video ${id}` });
    }
    if (url.host === 'youtube.googleapis.com')
      return Response.json({ error: { reason: 'quotaExceeded' } }, { status: 403 });
    if (url.pathname === '/feeds/videos.xml') {
      const videos = this.lists.get(url.searchParams.get('playlist_id') ?? '');
      if (!videos) return new Response(null, { status: 404 });
      const entry = (v: string) => `<entry><yt:videoId>${youTubeId(v)}</yt:videoId><title>${v}</title></entry>`;
      return new Response(`<feed><title>A list</title>${videos.map(entry).join('')}</feed>`);
    }
    const once = this.once.get(url.href);
    if (once) return once.open();
    const zip = this.zips.get(url.href);
    if (zip) {
      const from = Number(/^bytes=(\d+)/.exec(headers.get('range') ?? '')?.[1] ?? 0);
      this.parts.push({ link: url.href, from });
      if (from >= (this.stops.get(url.href) ?? Number.POSITIVE_INFINITY)) return new Response(null, { status: 410 });
      const moods = this.moods.get(url.href) ?? 0;
      this.moods.set(url.href, moods - 1);
      if (moods > 0) return new Response(zip, { headers: { 'accept-ranges': 'bytes' } });
      return part(zip, headers.get('range'));
    }
    const status = this.links.get(url.href);
    if (status === undefined) throw new TypeError('no such host');
    return new Response(status < 400 ? mp4 : null, {
      status: status === 200 ? 206 : status,
      headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-4095/5000000' },
    });
  }

  #drive(url: URL): Response {
    const film = (name: string, size: number) => ({
      id: driveId(name),
      ...(name.endsWith(' mkv')
        ? { name: name.replace(' mkv', '.mkv'), mimeType: 'video/x-matroska' }
        : { name: `${name}.mp4`, mimeType: 'video/mp4' }),
      size: String(size),
      md5Checksum: `md5-${name}-${size}`,
      videoMediaMetadata: { durationMillis: '60000' },
    });
    const parent = /'([^']+)' in parents/.exec(url.searchParams.get('q') ?? '')?.[1];
    if (parent) {
      const folder = [...this.folders].find(([name]) => driveId(name) === parent);
      return Response.json({ files: folder?.[1] ? folder[1].map((name) => film(name, 1000)) : [] });
    }
    const id = url.pathname.split('/').at(-1);
    for (const [name, inside] of this.folders)
      if (driveId(name) === id && inside) return Response.json({ id, name, mimeType: FOLDER });
    for (const [name, size] of this.files)
      if (driveId(name) === id && size !== false) return Response.json(film(name, size));
    return Response.json({ error: { errors: [{ reason: 'notFound' }] } }, { status: 404 });
  }
}

export class Once {
  asked = 0;
  sent = 0;
  isShut = false;
  readonly #file: Uint8Array<ArrayBuffer>;
  constructor(file: Uint8Array<ArrayBuffer>) {
    this.#file = file;
  }

  open(): Response {
    this.asked++;
    if (this.asked > 1) return new Response(null, { status: 410 });
    const body = new ReadableStream<Uint8Array>({
      pull: (to) => {
        const some = this.#file.slice(this.sent, this.sent + 64 * 1024);
        this.sent += some.length;
        if (some.length) to.enqueue(some);
        else to.close();
      },
      cancel: () => {
        this.isShut = true;
      },
    });
    return new Response(body, { headers: { 'content-length': String(this.#file.length) } });
  }
}

function part(file: Uint8Array<ArrayBuffer>, range: string | null): Response {
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? [];
  if (from === undefined) return new Response(file);
  const end = Math.min(file.length - 1, to ? Number(to) : file.length - 1);
  return new Response(file.slice(Number(from), end + 1), {
    status: 206,
    headers: { 'content-range': `bytes ${from}-${end}/${file.length}` },
  });
}

/** What passes for an MP4 of this size. */
export function filmOf(size: number, seed = 7): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) bytes[i] = (i * seed + (i >> 7)) & 255;
  bytes.set(mp4.subarray(0, 12));
  return bytes;
}

/** A zip as other programs make them. `squeezed` ones are packed, the rest are stored as they are. */
export async function zipOf(files: { name: string; bytes: Uint8Array<ArrayBuffer>; squeezed?: boolean }[]) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const list: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  const add = (to: Uint8Array<ArrayBuffer>[], ...more: Uint8Array<ArrayBuffer>[]) => {
    to.push(...more);
    if (to === parts) for (const one of more) at += one.length;
  };
  const numbers = (...values: [size: 2 | 4, value: number][]) => {
    const view = new DataView(new ArrayBuffer(values.reduce((sum, [size]) => sum + size, 0)));
    let i = 0;
    for (const [size, value] of values) {
      if (size === 2) view.setUint16(i, value, true);
      else view.setUint32(i, value, true);
      i += size;
    }
    return new Uint8Array(view.buffer);
  };
  for (const { name, bytes, squeezed } of files) {
    const title = new TextEncoder().encode(name);
    const packed = squeezed
      ? new Uint8Array(
          await new Response(
            new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw')),
          ).arrayBuffer(),
        )
      : bytes;
    const about: [2 | 4, number][] = [
      [2, 0],
      [2, squeezed ? 8 : 0],
      [4, 0],
      [4, 0],
      [4, packed.length],
      [4, bytes.length],
      [2, title.length],
      [2, 0],
    ];
    const start = at;
    add(list, numbers([4, 0x02014b50], [2, 20], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, start]), title);
    add(parts, numbers([4, 0x04034b50], [2, 20], ...about), title, packed);
  }
  const size = list.reduce((sum, one) => sum + one.length, 0);
  const n = files.length;
  const end = numbers([4, 0x06054b50], [2, 0], [2, 0], [2, n], [2, n], [4, size], [4, at], [2, 0]);
  return new Uint8Array(await new Blob([...parts, ...list, end]).arrayBuffer());
}
