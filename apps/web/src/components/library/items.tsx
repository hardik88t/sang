// What a media item is, in words and as a picture, and the videos of a playlist.
import { epLabel, parseItem, tidyTitle, type LibrarySource, type LibrarySummary, type MovieItem, type Visibility } from '@sang/core';
import { isFolder, itemFromKey, itemsOf, mediaAsMovie, playKey } from '@/lib/media';
import type { CoverIcon } from './CoverThumb';

export function itemLabel(s: LibrarySource): string {
  switch (s.type) {
    case 'drive': return s.count == null ? 'Drive folder' : `Drive folder · ${s.count} ${s.count === 1 ? 'video' : 'videos'}`;
    case 'ytPlaylist': return s.count == null ? 'YouTube playlist' : `YouTube playlist · ${s.count} ${s.count === 1 ? 'video' : 'videos'}`;
    case 'zip': return s.count == null ? 'Zip file' : `Zip file · ${s.count} ${s.count === 1 ? 'video' : 'videos'}`;
    case 'film': return s.missing ? 'On the PC · missing' : 'On the PC';
    case 'driveFile': return 'Google Drive';
    case 'youtube': return 'YouTube';
    case 'link': return 'Video link';
    case 'folder': return s.missing ? 'PC folder · missing' : `PC folder${s.where ? ` · ${s.where}` : ''}`;
    default: return 'Video';
  }
}

/** For a video that keeps failing. Sang never takes it out by itself. */
export const failingNote = (s: LibrarySource) => (s.type === 'link' ? 'Link may have expired' : 'May have been removed');

export const coverIcon = (type?: string): CoverIcon =>
  type === 'drive' || type === 'folder' || type === 'zip' ? 'folder' : type === 'youtube' || type === 'ytPlaylist' ? 'youtube' : type === 'driveFile' ? 'drive' : type === 'film' ? 'film' : 'link';

export const filmThumb = (m: MovieItem): string | null => (m.thumb === null ? null : m.thumb || `/thumb/${encodeURIComponent(m.path)}`);

/** The films of one folder item, wherever it's listed (`libId`: only as listed in that playlist, without its hidden ones). */
export function folderFilms(movies: MovieItem[], s: LibrarySource, libId?: string): MovieItem[] {
  const cols = s.type === 'ytPlaylist' ? [s.mediaId, s.key] : [s.mediaId, s.key, `drive:${s.id}`, `folder:${s.id}`];
  return movies.filter((m) => (m.in || []).some((w) => Boolean(w.col) && cols.includes(w.col) && !w.hidden && (!libId || w.lib === libId)));
}

export interface FolderRow {
  movie: MovieItem;
  playPath: string | null;
  title: string;
  tag: string;
}

/** A source's videos in watching order: a YouTube playlist's own, or a folder's by season and episode, else by name. */
export function folderRows(films: MovieItem[], libId?: string): FolderRow[] {
  return films
    .map((m) => {
      const where = m.in?.find((w) => w.col && (!libId || w.lib === libId)) || m.in?.[0];
      const rel = where?.rel || m.name;
      const info = parseItem(m.name, rel);
      const playPath = m.playable || m.drive || m.yt || m.link ? m.path : m.convertedTo || null;
      return { movie: m, playPath, title: info.title, season: info.season ?? 0, episode: info.episode ?? 0, rel, n: where?.n ?? 0 };
    })
    .sort((a, b) => a.n - b.n || a.season - b.season || a.episode - b.episode || a.rel.localeCompare(b.rel, undefined, { numeric: true }))
    .map((x, i) => ({ movie: x.movie, playPath: x.playPath, title: x.title, tag: x.season || x.episode ? epLabel(x.season, x.episode) : `#${i + 1}` }));
}

export interface PlaylistRow {
  /** The video. */
  item: LibrarySource;
  movie: MovieItem | null;
  /** What a room plays; null while it still needs converting on the PC. */
  path: string | null;
  title: string;
  /** Which of the playlist's items it is, or is in. */
  at: number;
  /** It's there because its folder or YouTube playlist holds it. */
  fromSource: boolean;
}

/** A playlist's videos in order, each once: its own, and those of the source it follows. */
export function playlistRows(items: LibrarySource[], movies: MovieItem[], libId: string): PlaylistRow[] {
  const byPath = new Map(movies.map((m) => [m.path, m]));
  const seen = new Set<string>();
  return items.flatMap((s, at): PlaylistRow[] => {
    if (isFolder(s)) {
      return folderRows(folderFilms(movies, s, libId), libId).flatMap((r) => {
        const item = itemFromKey(r.movie.path, r.movie.name);
        return item ? [{ item, movie: r.movie, path: r.playPath, title: r.title, at, fromSource: true }] : [];
      });
    }
    const key = playKey(s);
    if (!key) return [];
    const movie = byPath.get(key) || mediaAsMovie(s, libId);
    const path = s.missing ? null : movie?.playable === false && !movie.drive ? movie.convertedTo || null : key;
    return [{ item: s, movie, path, title: tidyTitle(s.name || '') || s.name || 'Video', at, fromSource: false }];
  }).filter((r) => {
    const key = playKey(r.item)!;
    return !seen.has(key) && seen.add(key);
  });
}

/** Everything a playlist plays, in order. */
export const playOrder = (items: LibrarySource[], movies: MovieItem[], libId: string): Array<{ path: string; title: string; movie: MovieItem | null }> =>
  playlistRows(items, movies, libId).flatMap(({ path, title, movie }) => (path ? [{ path, title, movie }] : []));

/** Every video in the Library, those of imported playlists after one's own, each with the playlists it's in. */
export function everyVideo(videos: LibrarySource[], playlists: LibrarySummary[], movies: MovieItem[]): LibrarySource[] {
  const lists = new Map<string, Set<string>>();
  const more = new Map<string, LibrarySource>();
  for (const l of playlists) {
    for (const r of playlistRows(itemsOf(l), movies, l.id)) {
      const key = playKey(r.item)!;
      if (!lists.has(key)) lists.set(key, new Set());
      lists.get(key)!.add(l.id);
      if (r.fromSource && l.owned !== false) more.set(key, r.item);
    }
  }
  const out = videos.map((v) => {
    const key = playKey(v) || '';
    more.delete(key);
    return { ...v, lists: [...new Set([...(v.lists || []), ...(lists.get(key) || [])])] };
  });
  return [...out, ...[...more].map(([key, v]) => ({ ...v, lists: [...lists.get(key)!] }))];
}

/**
 * Who can see one of your videos: whoever sees a playlist of yours it's in, so
 * the most open of those; in none, its own level. Other people's playlists
 * don't count. Undefined on the PC's Sang, which has no levels.
 */
export function levelOf(v: LibrarySource, playlists: LibrarySummary[]): Visibility | undefined {
  const levels = playlists.filter((l) => l.owned !== false && v.lists?.includes(l.id)).map((l) => l.visibility);
  return (['public', 'unlisted', 'private'] as const).find((x) => levels.includes(x)) ?? v.visibility;
}

/** Why a YouTube playlist isn't all here, and what whoever runs this Sang can do. */
export function partialNote(why: string): string {
  const fix = {
    nokey: 'Sang has no Google key for YouTube. Whoever runs this Sang can add one.',
    off: 'The YouTube Data API is off for Sang’s Google key. Whoever runs this Sang can turn it on in Google Cloud.',
    blocked: 'Sang’s Google key isn’t allowed to use the YouTube Data API. Whoever runs this Sang can allow it in Google Cloud.',
    limit: 'Google’s limit for today is used up. Refresh this playlist tomorrow.',
  }[why] || 'YouTube refused to list the rest. Refresh it later.';
  return `Only 15 of its videos show here. ${fix}`;
}
