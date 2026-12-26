// The films behind the Library's items, as the server lists them, with this
// person's place in each and what this device has downloaded.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleStop, Download } from 'lucide-react';
import { formatClock, tidyTitle, type LibrarySource, type MovieItem } from '@sang/core';
import { api } from '@/lib/api';
import { copySaid, isMaking } from '@/lib/copies';
import { cancelDownloads, downloadAll, downloadJobFor, downloadsSupported, useDownloads, type DownloadJob } from '@/lib/downloads';
import { isFolder, mediaAsMovie } from '@/lib/media';
import { fractionOf, resumeAt } from '@/lib/watched';
import type { SavedFilmEntry } from '@/lib/saver';
import { failingNote, filmThumb, folderFilms, itemLabel } from './items';
import type { RecentEntry } from './useMediaMenu';

export function useFilms(saved: SavedFilmEntry[]) {
  const { data } = useQuery({ queryKey: ['movies'], queryFn: () => api.movies(), staleTime: 20_000 });
  const downloads = useDownloads();
  const movies = data?.movies || [];
  const recent = (data?.recent || []) as RecentEntry[];
  const byPath = useMemo(() => new Map(movies.map((m) => [m.path, m])), [movies]);
  const savedPct = (movie: string) => saved.find((x) => x.movie === movie || x.path === movie)?.pct ?? 0;
  const progress = data?.progress;
  const posOf = (path: string) => recent.find((r) => r.movie === path)?.pos;

  // How an item shows in a row or a card.
  const look = (s: LibrarySource, libId?: string) => {
    const name = s.name || s.id || 'Video';
    if (isFolder(s)) {
      const films = folderFilms(movies, s, libId);
      const n = films.length || s.count || 0;
      return {
        name,
        folder: true as const,
        films,
        thumbs: [...new Set(films.map(filmThumb).filter((x): x is string => Boolean(x)))],
        badge: s.missing ? 'Missing' : `${n} ${n === 1 ? 'video' : 'videos'}`,
        sub: s.type === 'drive' ? 'Google Drive folder' : s.type === 'ytPlaylist' ? 'YouTube playlist' : s.type === 'zip' ? 'Zip file' : itemLabel(s),
        failing: false,
        pct: 0,
        path: null,
        convert: null,
        pos: undefined,
        job: null as DownloadJob | null,
        savedPct: 0,
      };
    }
    const movie = mediaAsMovie(s, libId);
    const film = movie ? byPath.get(movie.path) : undefined;
    const onPC = s.type === 'film';
    const path = s.missing ? null : onPC && film?.playable === false ? film.convertedTo || null : movie?.path || null;
    const job = movie ? downloadJobFor(onPC ? film || movie : { ...movie, ...(film?.size ? { size: film.size } : {}) }, name) : null;
    const got = job ? savedPct(job.movie) : 0;
    const dl = job ? downloads.items.get(job.movie) : undefined;
    const state = dl?.state === 'downloading' ? ` · Downloading ${dl.pct}%` : dl?.state === 'queued' ? ' · Waiting to download' : dl?.state === 'paused' ? ` · Download paused at ${dl.pct}%` : got >= 100 ? ' · Downloaded' : '';
    const dur = film?.duration || recent.find((r) => r.movie === movie?.path)?.duration || 0;
    const pos = movie ? resumeAt(posOf(movie.path), dur) : undefined;
    const src = s.thumb || movie?.thumb || null;
    const working = film?.job?.state === 'running' ? `Converting ${Math.floor(film.job.pct || 0)}%` : film?.job?.state === 'queued' ? 'Waiting to convert' : '';
    return {
      name: tidyTitle(name) || name,
      folder: false as const,
      films: film ? [film] : movie ? [movie] : [],
      thumbs: src ? [src] : [],
      badge: dur ? formatClock(dur) : undefined,
      sub: onPC && !path && !s.missing ? working || 'Needs converting' : `${s.failing ? failingNote(s) : itemLabel(s)}${isMaking(s.copy) ? ` · ${copySaid(s.copy)}` : ''}${state}`,
      failing: Boolean(s.failing),
      convert: onPC && !path && !s.missing && !working ? movie!.path : null,
      pct: fractionOf(progress, movie?.path) || (pos && dur ? pos / dur : 0),
      path,
      pos,
      job,
      savedPct: got,
    };
  };

  const jobsOf = (films: MovieItem[]) => {
    const out: DownloadJob[] = [];
    for (const m of films) {
      const job = downloadJobFor(m, tidyTitle(m.name) || m.name);
      if (job && !out.some((j) => j.movie === job.movie)) out.push(job);
    }
    return out;
  };
  // "Download all" for a playlist or a folder, or "Cancel" while its films download.
  const downloadAllButton = (films: MovieItem[], label: string) => {
    if (!downloadsSupported()) return null;
    const jobs = jobsOf(films);
    const active = jobs.filter((j) => ['queued', 'downloading'].includes(downloads.items.get(j.movie)?.state || '')).map((j) => j.movie);
    const todo = jobs.filter((j) => savedPct(j.movie) < 100);
    if (!active.length && !todo.length) return null;
    const title = active.length
      ? `Stop the ${active.length} ${active.length === 1 ? 'download' : 'downloads'} from ${label} (what’s downloaded stays)`
      : `Download ${todo.length} ${todo.length === 1 ? 'film' : 'films'} from ${label} to this device, one at a time, to watch offline`;
    const Icon = active.length ? CircleStop : Download;
    return (
      <button type="button" onClick={() => (active.length ? cancelDownloads(active) : void downloadAll(todo, label))} title={title} aria-label={title} className="sang-chip-btn">
        <Icon className="h-4 w-4" />
        <span>{active.length ? `Cancel (${active.length})` : 'Download'}</span>
      </button>
    );
  };

  return { movies, recent, progress, byPath, posOf, savedPct, look, downloadAllButton };
}
