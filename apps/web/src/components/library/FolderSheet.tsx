// A folder's videos (a Drive folder or a PC folder), opened inside Sang:
// each one plays on tap and has its Download button, like Home's folder sheet.
import { useMemo, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Play, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { epLabel, formatClock, parseItem, type MovieItem } from '@sang/core';
import { api } from '@/lib/api';
import { downloadJobFor } from '@/lib/downloads';
import { DownloadButton } from '@/components/DownloadButton';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/primitives';
import { CoverThumb } from './CoverThumb';

export interface FolderView {
  name: string;
  libId: string;
  films: MovieItem[];
  url?: string;
  drive?: boolean;
}

interface Row {
  movie: MovieItem;
  playPath: string | null;
  title: string;
  tag: string;
  thumb: string | null;
}

export const filmThumb = (m: MovieItem): string | null =>
  m.thumb === null ? null : m.thumb || `/thumb/${encodeURIComponent(m.path)}`;

export function FolderSheet({
  folder,
  onClose,
  onPlay,
  savedPct,
  posOf,
  downloadAll,
}: {
  folder: FolderView | null;
  onClose: () => void;
  onPlay: (path: string, title: string, pos?: number) => void;
  savedPct: (movie: string) => number;
  posOf: (path: string) => number | undefined;
  downloadAll?: ReactNode;
}) {
  const qc = useQueryClient();
  const convert = useMutation({
    mutationFn: (path: string) => api.convertMovie(path),
    onSuccess: () => {
      toast.success('Added to conversion queue');
      void qc.invalidateQueries({ queryKey: ['movies'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = useMemo<Row[]>(() => {
    if (!folder) return [];
    const list = folder.films.map((m) => {
      const rel = m.in?.find((w) => w.lib === folder.libId)?.rel || m.name;
      const info = parseItem(m.name, rel);
      const playPath = m.playable || m.drive || m.yt || m.link ? m.path : m.convertedTo || null;
      return { movie: m, playPath, title: info.title, season: info.season ?? 0, episode: info.episode ?? 0, rel };
    });
    list.sort((a, b) => a.season - b.season || a.episode - b.episode || a.rel.localeCompare(b.rel, undefined, { numeric: true }));
    return list.map((x, i) => ({
      movie: x.movie,
      playPath: x.playPath,
      title: x.title,
      tag: x.season || x.episode ? epLabel(x.season, x.episode) : `#${i + 1}`,
      thumb: filmThumb(x.movie),
    }));
  }, [folder]);

  const play = (r: Row) => {
    if (!r.playPath || !folder) return;
    onClose();
    onPlay(r.playPath, `${folder.name} · ${r.tag}`, posOf(r.playPath) ?? posOf(r.movie.path));
  };
  const first = rows.find((r) => r.playPath);

  return (
    <Sheet
      open={Boolean(folder)}
      onClose={onClose}
      title={folder?.name}
      subtitle={`${rows.length} ${rows.length === 1 ? 'video' : 'videos'}`}
      tall={rows.length > 6}
    >
      {folder && (
        <div className="space-y-3 px-5 pb-4">
          {(first || downloadAll || folder.url) && (
            <div className="flex flex-wrap items-center gap-2">
              {first && (
                <Button className="flex-1" onClick={() => play(first)}>
                  <Play className="h-4 w-4" /> Play {first.tag}
                </Button>
              )}
              {downloadAll}
            </div>
          )}

          {rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              {folder.drive ? 'No videos listed yet. Try Refresh on the library.' : 'No videos in this folder.'}
            </p>
          ) : (
            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
              {rows.map((r) => {
                const job = downloadJobFor(r.movie, r.title);
                const dur = r.movie.duration ? formatClock(r.movie.duration) : '';
                const pos = posOf(r.movie.path) ?? (r.playPath ? posOf(r.playPath) : undefined);
                const pct = pos && r.movie.duration ? pos / r.movie.duration : 0;
                return (
                  <div key={r.movie.path} className="group flex items-center pr-2">
                    <button
                      type="button"
                      disabled={!r.playPath}
                      onClick={() => play(r)}
                      className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left hover:bg-[var(--hover)] cursor-pointer disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <CoverThumb
                        srcs={r.thumb ? [r.thumb] : []}
                        name={r.title}
                        icon={r.movie.drive ? 'drive' : 'film'}
                        pct={pct}
                        small
                        className="w-28 shrink-0 !rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-sm font-medium leading-5">
                          <span className="mr-1.5 font-mono text-xs text-muted-foreground">{r.tag}</span>
                          {r.title}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {r.playPath ? dur || (r.movie.drive ? 'Google Drive' : 'On the PC') : <span className="text-[var(--warn)]">Needs converting</span>}
                        </div>
                      </div>
                    </button>
                    {r.playPath ? (
                      <DownloadButton job={job} savedPct={job ? savedPct(job.movie) : 0} variant="row" />
                    ) : r.movie.job?.state === 'running' || r.movie.job?.state === 'queued' ? (
                      <span className="px-2 text-xs text-[var(--warn)]">
                        {r.movie.job.state === 'running' ? `${Math.floor(r.movie.job.pct || 0)}%` : 'Waiting'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => convert.mutate(r.movie.path)}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--chip)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--chip-hover)] cursor-pointer"
                      >
                        <Wand2 className="h-3 w-3" /> Convert
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {folder.url && (
            <a
              href={folder.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open in Google Drive
            </a>
          )}
        </div>
      )}
    </Sheet>
  );
}
