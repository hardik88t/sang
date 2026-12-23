// What this room can play, by playlist: play a video now, put it at the end of
// the queue, or play a whole playlist or folder, which becomes the queue. On a
// phone it's a panel under the video, like the queue; on a computer, a window.
import { useRef, type ReactNode } from 'react';
import { HardDriveUpload, Link2, ListPlus, Play, RefreshCw, X } from 'lucide-react';
import { formatClock, tidyTitle, type LibrarySummary, type MovieItem } from '@sang/core';
import { pickerGroups } from '@/lib/queue';
import type { SideSwipe } from '@/lib/sideSwipe';
import { usePullDown } from '@/lib/usePullDown';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/primitives';

function Panel({ leaving, side, onClose, children }: { leaving?: boolean; side?: SideSwipe | null; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  usePullDown(box, onClose, !side);
  return (
    <section ref={box} aria-label="Add videos" {...(side || {})} className={`sang-watch-queue ${leaving ? 'is-leaving' : ''} ${side ? 'touch-pan-y' : ''} flex min-h-0 min-w-0 flex-col overflow-hidden bg-background`}>
      <div className="sang-sheet-grip mx-auto mt-3 h-1 w-9 shrink-0 rounded-full bg-[var(--chip-hover)]" aria-hidden />
      {children}
    </section>
  );
}

export function AddVideosSheet({ panel, leaving, side, noX, onClose, movies, libraries, playing, query, setQuery, emptyText, onPlay, onQueue, onPlayAll, onLink, onFile, onRefresh }: {
  /** Under the video, not in a window over it. */
  panel: boolean;
  leaving?: boolean;
  /** Beside the video in fullscreen: a swipe to the side closes it, not a pull down. */
  side?: SideSwipe | null;
  /** The queue button closes it, so it has no X. */
  noX?: boolean;
  onClose: () => void;
  movies: MovieItem[];
  libraries: LibrarySummary[];
  playing: string | null | undefined;
  query: string;
  setQuery: (q: string) => void;
  emptyText: string;
  onPlay: (m: MovieItem) => void;
  onQueue: (m: MovieItem) => void;
  onPlayAll: (name: string, films: MovieItem[]) => void;
  onLink: () => void;
  onFile: () => void;
  onRefresh: () => void;
}) {
  const q = query.trim().toLowerCase();
  const groups = pickerGroups(movies, libraries)
    .map((g) => ({ ...g, films: q ? g.films.filter((m) => `${m.name} ${m.path} ${g.name}`.toLowerCase().includes(q)) : g.films }))
    .filter((g) => g.films.length);

  const body = (
      <div className={`flex min-h-0 flex-col ${panel ? 'flex-1' : 'h-full'}`}>
        <div className="flex shrink-0 touch-none items-center gap-2 px-3 pb-2 pt-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search videos to add"
            aria-label="Search videos to add"
            className="h-10 min-w-0 flex-1 rounded-full border border-[var(--input-line)] bg-[var(--input)] px-4 text-sm outline-none placeholder:text-muted-foreground focus:border-[var(--link)]"
          />
          <button type="button" onClick={onRefresh} className="sang-icon-btn !h-10 !w-10" title="Refresh" aria-label="Refresh the list">
            <RefreshCw className="h-4 w-4" />
          </button>
          {!noX && (
            <button type="button" onClick={onClose} className="sang-icon-btn !h-10 !w-10" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className="flex shrink-0 touch-none gap-2 border-b border-border px-4 pb-2.5">
          <Button size="sm" variant="secondary" onClick={onLink}><Link2 className="h-4 w-4" /> Paste a link</Button>
          <Button size="sm" variant="secondary" onClick={onFile}><HardDriveUpload className="h-4 w-4" /> A file on this device</Button>
        </div>
        <div data-pull-list className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1 ${side ? 'touch-pan-y' : ''}`} style={{ paddingBottom: panel ? 'max(12px, env(safe-area-inset-bottom))' : 4 }}>
          {groups.length === 0 && <p className="px-5 py-8 text-center text-sm text-muted-foreground">{q ? 'Nothing here matches.' : emptyText}</p>}
          {groups.map((g) => (
            <section key={g.key} className="pb-2">
              <div className="flex min-h-11 items-center justify-between gap-3 px-4">
                <h3 className="min-w-0 truncate text-sm font-semibold">{g.name}</h3>
                {!q && g.films.length > 1 && (
                  <button type="button" onClick={() => onPlayAll(g.name, g.films)} aria-label={`Play all of ${g.name}`} className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--chip)] px-3 text-xs font-medium hover:bg-[var(--chip-hover)]">
                    <Play className="h-3.5 w-3.5" /> Play all
                  </button>
                )}
              </div>
              {g.films.map((m) => {
                const isNow = m.path === playing;
                return (
                  <div key={m.path} className={`flex items-center gap-2 px-4 py-2 hover:bg-[var(--hover)] ${isNow ? 'bg-[var(--coral)]/10' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{tidyTitle(m.name)}</div>
                      {(Boolean(m.duration) || isNow) && (
                        <div className="text-xs text-muted-foreground">
                          {[m.duration ? formatClock(m.duration) : '', isNow ? 'Playing now' : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <Button size="icon" variant="secondary" className="h-9 w-9 shrink-0" onClick={() => onQueue(m)} title="Add to the queue" aria-label={`Add ${tidyTitle(m.name)} to the queue`}>
                      <ListPlus className="h-4 w-4" />
                    </Button>
                    <Button size="sm" className="shrink-0" variant={isNow ? 'secondary' : 'default'} onClick={() => onPlay(m)}>{isNow ? 'Restart' : 'Play'}</Button>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
  );
  return panel ? <Panel leaving={leaving} side={side} onClose={onClose}>{body}</Panel> : <Sheet open onClose={onClose} tall>{body}</Sheet>;
}
