// What a media item is, in words and as an icon, and the films in it.
import { Cloud, Folder, FolderOpen, Link2, Youtube } from 'lucide-react';
import { epLabel, parseItem, tidyTitle, type LibrarySource, type MovieItem } from '@sang/core';
import { isFolder, mediaAsMovie, playKey } from '@/lib/media';
import type { CoverIcon } from './CoverThumb';

export function itemLabel(s: LibrarySource): string {
  switch (s.type) {
    case 'drive': return s.count == null ? 'Drive folder' : `Drive folder · ${s.count} ${s.count === 1 ? 'video' : 'videos'}`;
    case 'driveFile': return 'Google Drive';
    case 'youtube': return 'YouTube';
    case 'link': return 'Video link';
    case 'folder': return s.missing ? 'PC folder · missing' : `PC folder${s.where ? ` · ${s.where}` : ''}`;
    default: return 'Video';
  }
}

export function ItemIcon({ type, className = 'h-4 w-4' }: { type?: string; className?: string }) {
  if (type === 'drive') return <FolderOpen className={className} />;
  if (type === 'driveFile') return <Cloud className={className} />;
  if (type === 'youtube') return <Youtube className={className} />;
  if (type === 'folder') return <Folder className={className} />;
  return <Link2 className={className} />;
}

export const coverIcon = (type?: string): CoverIcon =>
  type === 'drive' || type === 'folder' ? 'folder' : type === 'youtube' ? 'youtube' : type === 'driveFile' ? 'drive' : 'link';

/** The films of one folder item, wherever it's listed (`libId`: only as listed in that playlist, without its hidden ones). */
export function folderFilms(movies: MovieItem[], s: LibrarySource, libId?: string): MovieItem[] {
  const cols = [s.mediaId, s.key, `drive:${s.id}`, `folder:${s.id}`];
  return movies.filter((m) => (m.in || []).some((w) => Boolean(w.col) && cols.includes(w.col) && !w.hidden && (!libId || w.lib === libId)));
}

export interface FolderRow {
  movie: MovieItem;
  playPath: string | null;
  title: string;
  tag: string;
}

/** A folder's films in watching order: by season and episode, else by name. */
export function folderRows(films: MovieItem[], libId?: string): FolderRow[] {
  return films
    .map((m) => {
      const rel = (m.in?.find((w) => w.col && (!libId || w.lib === libId)) || m.in?.[0])?.rel || m.name;
      const info = parseItem(m.name, rel);
      const playPath = m.playable || m.drive || m.yt || m.link ? m.path : m.convertedTo || null;
      return { movie: m, playPath, title: info.title, season: info.season ?? 0, episode: info.episode ?? 0, rel };
    })
    .sort((a, b) => a.season - b.season || a.episode - b.episode || a.rel.localeCompare(b.rel, undefined, { numeric: true }))
    .map((x, i) => ({ movie: x.movie, playPath: x.playPath, title: x.title, tag: x.season || x.episode ? epLabel(x.season, x.episode) : `#${i + 1}` }));
}

/** Everything a playlist plays, in order, its folders opened out. */
export function playOrder(items: LibrarySource[], movies: MovieItem[], libId: string): Array<{ path: string; title: string; movie: MovieItem | null }> {
  const byPath = new Map(movies.map((m) => [m.path, m]));
  return items.flatMap((s) => {
    if (isFolder(s)) {
      return folderRows(folderFilms(movies, s, libId), libId).flatMap((r) => (r.playPath ? [{ path: r.playPath, title: r.title, movie: r.movie }] : []));
    }
    const path = playKey(s);
    return path ? [{ path, title: tidyTitle(s.name || '') || s.name || 'Video', movie: byPath.get(path) || mediaAsMovie(s, libId) }] : [];
  });
}
