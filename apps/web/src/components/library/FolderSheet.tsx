// A folder's videos (a Drive folder or a PC folder), opened inside Sang:
// each one plays on tap and has its Download button, like Home's folder sheet.
import { useMemo, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Play, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatClock, type MovieItem } from '@sang/core';
import { api } from '@/lib/api';
import { downloadJobFor } from '@/lib/downloads';
import type { PlayAllItem } from '@/lib/playAll';
import { DownloadButton } from '@/components/DownloadButton';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/primitives';
import { CoverThumb } from './CoverThumb';
import { MenuButton } from './MenuSheet';
import { folderRows, type FolderRow } from './items';

export interface FolderView {
  name: string;
  /** The playlist it's opened from; left out in the Library. */
  libId?: string;
  films: MovieItem[];
  url?: string;
  drive?: boolean;
}

interface Row extends FolderRow {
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
  onMore,
}: {
  folder: FolderView | null;
  onClose: () => void;
  /** `rest`: the ones after it in this folder, for the queue. */
  onPlay: (path: string, title: string, pos?: number, rest?: PlayAllItem[], from?: string) => void;
  savedPct: (movie: string) => number;
  posOf: (path: string) => number | undefined;
  downloadAll?: ReactNode;
  onMore?: (r: FolderRow) => void;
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

  const rows = useMemo<Row[]>(
    () => (folder ? folderRows(folder.films, folder.libId).map((r) => ({ ...r, thumb: filmThumb(r.movie) })) : []),
    [folder],
  );

  const play = (r: Row) => {
    if (!r.playPath || !folder) return;
    onClose();
    const title = (x: Row) => `${folder.name} · ${x.tag}`;
    const rest = rows.slice(rows.indexOf(r) + 1).flatMap((x) => (x.playPath ? [{ path: x.playPath, title: title(x) }] : []));
    onPlay(r.playPath, title(r), posOf(r.playPath) ?? posOf(r.movie.path), rest, folder.name);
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
              {folder.drive ? 'No videos listed yet. Try Refresh in the ⋮ menu.' : 'No videos in this folder.'}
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
                    {onMore && r.playPath && <MenuButton name={r.title} onClick={() => onMore(r)} className="!h-9 !w-9" />}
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
