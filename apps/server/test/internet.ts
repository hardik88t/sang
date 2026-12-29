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
  asked: string[] = [];

  constructor() {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      this.asked.push(url.href);
      return this.#answer(url, new Headers(init?.headers));
    });
  }

  #answer(url: URL, headers: Headers): Response {
    if (url.host === 'www.googleapis.com') {
      if (headers.get('referer') !== 'https://sang.test/') return Response.json({}, { status: 403 });
      return this.#drive(url);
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
      name: `${name}.mp4`,
      mimeType: 'video/mp4',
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
