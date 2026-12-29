// What a pasted text means. The page and the server both ask, so this knows nothing of either.

/** Where a video is from. `sang`: only here, as a smaller copy that the admin had made. */
export type VideoKind = FilmKind | 'zip' | 'sang';
export type SourceKind = 'drive_folder' | 'youtube_playlist' | 'zip';
export type FilmKind = 'drive' | 'youtube' | 'link';

export type Pasted =
  | {
      is: 'film';
      kind: FilmKind;
      ref: string;
      /** Seconds: a YouTube link may name a moment. */
      from?: number;
      /** The YouTube playlist it was opened from. */
      list?: string;
    }
  | { is: 'source'; kind: SourceKind; ref: string };

const DRIVE_ID = /^[\w-]{20,}$/;
const YT_ID = /^[\w-]{11}$/;
const YT_LIST = /^[\w-]{2,64}$/;
/** Mixes made up on the spot, and lists that only their owner can open. */
const NO_LIST = /^(RD|UL|(WL|LL|LM|HL)$)/;
const MOST_LINK = 2000;
const LINK = /https?:\/\/[^\s"'<>]+/i;
/** Without the comma or full stop of the sentence it was in. */
const bare = (link: string) => link.replace(/[,.;!?]+$/, '');

export const isYouTubeId = (id: unknown): id is string => typeof id === 'string' && YT_ID.test(id);
export const isDriveId = (id: unknown): id is string => typeof id === 'string' && DRIVE_ID.test(id);

/** The first link in a text: people share a title and a link together. */
export function firstLink(text: string): URL | null {
  const found = LINK.exec(text)?.[0];
  if (!found) return null;
  try {
    return new URL(bare(found));
  } catch {
    return null;
  }
}

/** Every link in a text, each once, in order. */
export function allLinks(text: string): string[] {
  const found = text.match(new RegExp(LINK, 'gi')) ?? [];
  return [...new Set(found.map(bare))].filter((l) => l.length <= MOST_LINK && firstLink(l));
}

function driveFile(u: URL): string | null {
  const id = /\/file\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get('id');
  return isDriveId(id) ? id : null;
}

function driveFolder(u: URL): string | null {
  const id =
    /\/folders\/([\w-]+)/.exec(u.pathname)?.[1] ??
    (u.pathname.endsWith('/embeddedfolderview') ? u.searchParams.get('id') : null);
  return isDriveId(id) ? id : null;
}

function youTubeVideo(u: URL, host: string): string | null {
  let id: string | null | undefined = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else id = /^\/(?:shorts|live|embed|v)\/([\w-]{11})/.exec(u.pathname)?.[1] ?? u.searchParams.get('v');
  return isYouTubeId(id) ? id : null;
}

function youTubeList(u: URL): string | null {
  const id = u.searchParams.get('list');
  return id && YT_LIST.test(id) && !NO_LIST.test(id) ? id : null;
}

/** 90, 90s, 1m30s, 1h2m. */
function seconds(text: string | null | undefined): number {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(text ?? '');
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/**
 * What a link is. A video's link that also names a playlist is the video. Null when
 * there is no web link in the text at all.
 */
export function readLink(text: string): Pasted | null {
  const u = firstLink(text);
  if (!u) return null;
  const host = u.hostname.toLowerCase();
  if (host === 'drive.google.com' || host === 'docs.google.com' || host === 'drive.usercontent.google.com') {
    const folder = driveFolder(u);
    if (folder) return { is: 'source', kind: 'drive_folder', ref: folder };
    const file = driveFile(u);
    if (file) return { is: 'film', kind: 'drive', ref: file };
  }
  const site = host.replace(/^(www|m|music)\./, '');
  if (site === 'youtu.be' || site === 'youtube.com' || site === 'youtube-nocookie.com') {
    const video = youTubeVideo(u, site);
    const list = youTubeList(u);
    if (video) {
      const from = seconds(
        u.searchParams.get('t') ?? u.searchParams.get('start') ?? /(?:^#|&)t=([^&]+)/.exec(u.hash)?.[1],
      );
      return { is: 'film', kind: 'youtube', ref: video, ...(from ? { from } : {}), ...(list ? { list } : {}) };
    }
    if (list) return { is: 'source', kind: 'youtube_playlist', ref: list };
  }
  if (u.href.length > MOST_LINK) return null;
  if (/\.zip$/i.test(u.pathname)) return { is: 'source', kind: 'zip', ref: u.href };
  return { is: 'film', kind: 'link', ref: u.href };
}

/** Where a film can be opened outside Sang. A link is its own; a zip's films and Sang's own have no address. */
export function pageOf(kind: VideoKind, ref: string): string | null {
  if (kind === 'drive') return `https://drive.google.com/file/d/${ref}/view`;
  if (kind === 'youtube') return `https://www.youtube.com/watch?v=${ref}`;
  return kind === 'link' ? ref : null;
}

/** The picture its own site has of it. */
export function thumbOf(kind: VideoKind, ref: string): string | null {
  if (kind === 'drive') return `https://drive.google.com/thumbnail?id=${ref}&sz=w480`;
  return kind === 'youtube' ? `https://i.ytimg.com/vi/${ref}/mqdefault.jpg` : null;
}
