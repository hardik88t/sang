// What this room can play, by playlist: play a video now, put it at the end of
// the queue, or play a whole playlist or folder, which becomes the queue. On a
// phone it's a panel under the video, like the queue; on a computer, a window.
import { useWatched } from '@/lib/watched';
import { useRef, type ReactNode } from 'react';
import { HardDriveUpload, Link2, ListPlus, ListVideo, Play, RefreshCw, Search, X } from 'lucide-react';
import { formatClock, tidyTitle, type LibrarySummary, type MovieItem } from '@sang/core';
import { pickerGroups } from '@/lib/queue';
import { itemFromKey } from '@/lib/media';
import { coverIcon } from '@/components/library/items';
import { CoverThumb } from '@/components/library/CoverThumb';
import type { SideSwipe } from '@/lib/sideSwipe';
import { usePullDown } from '@/lib/usePullDown';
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

export function AddVideosSheet({ panel, leaving, side, noX, onClose, movies, libraries, playing, queued, query, setQuery, emptyText, onPlay, onQueue, onPlayAll, onLink, onFile, onRefresh }: {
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
  /** The keys of the videos already in the queue. */
  queued: ReadonlySet<string>;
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
  const watched = useWatched();
  const q = query.trim().toLowerCase();
  const groups = pickerGroups(movies, libraries)
    .map((g) => ({ ...g, films: q ? g.films.filter((m) => `${m.name} ${m.path} ${g.name}`.toLowerCase().includes(q)) : g.films }))
    .filter((g) => g.films.length);

  const chip = 'inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-[var(--chip)] px-3.5 text-[13px] font-medium hover:bg-[var(--chip-hover)]';
  const body = (
    <div className={`flex min-h-0 flex-col ${panel ? 'flex-1' : 'h-full'}`}>
      <div className="flex shrink-0 touch-none items-center gap-2 px-3 pb-2 pt-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search videos to add"
            aria-label="Search videos to add"
            className="h-10 w-full rounded-full border border-[var(--input-line)] bg-[var(--input)] pl-10 pr-4 text-sm outline-none placeholder:text-muted-foreground focus:border-[var(--link)]"
          />
        </div>
        <button type="button" onClick={onRefresh} className="sang-icon-btn !h-10 !w-10" title="Refresh" aria-label="Refresh the list">
          <RefreshCw className="h-4 w-4" />
        </button>
        {!noX && (
          <button type="button" onClick={onClose} className="sang-icon-btn !h-10 !w-10" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      <div className="flex shrink-0 touch-none gap-2 overflow-x-auto px-3 pb-2.5 [scrollbar-width:none]">
        <button type="button" onClick={onLink} className={chip}><Link2 className="h-4 w-4" /> Paste a link</button>
        <button type="button" onClick={onFile} className={chip}><HardDriveUpload className="h-4 w-4" /> A file on this device</button>
      </div>
      <div data-pull-list className={`min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border ${side ? 'touch-pan-y' : ''}`} style={{ paddingBottom: panel ? 'max(12px, env(safe-area-inset-bottom))' : 4 }}>
        {groups.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted-foreground">{q ? 'Nothing here matches.' : emptyText}</p>}
        {groups.map((g) => (
          <section key={g.key} className="pb-1">
            <div className="sticky top-0 z-10 flex min-h-11 items-center justify-between gap-3 bg-background/95 px-4 backdrop-blur">
              <h3 className="min-w-0 truncate text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{g.name} <span className="font-normal">· {g.films.length}</span></h3>
              {!q && g.films.length > 1 && (
                <button type="button" onClick={() => onPlayAll(g.name, g.films)} aria-label={`Play all of ${g.name}`} className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--chip)] px-3 text-xs font-medium hover:bg-[var(--chip-hover)]">
                  <Play className="h-3.5 w-3.5" fill="currentColor" /> Play all
                </button>
              )}
            </div>
            {g.films.map((m) => {
              const isNow = m.path === playing;
              const inQueue = queued.has(m.path);
              const title = tidyTitle(m.name);
              const src = itemFromKey(m.path, title);
              return (
                <div key={m.path} className={`flex items-center gap-3 px-4 py-1.5 hover:bg-[var(--hover)] ${isNow ? 'bg-[var(--coral)]/10' : ''}`}>
                  <button type="button" onClick={() => onPlay(m)} tabIndex={-1} aria-hidden="true" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
                    <CoverThumb
                      srcs={src?.thumb ? [src.thumb] : []}
                      name={title}
                      icon={src ? coverIcon(src.type) : 'film'}
                      small
                      pct={watched(m.path)}
                      className="!w-[104px] shrink-0 !rounded-lg"
                      overlay={isNow ? <span className="absolute inset-0 grid place-items-center bg-black/55 text-[var(--coral)]"><Play className="h-5 w-5" fill="currentColor" /></span> : undefined}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words text-sm font-medium leading-[19px]">{title}</span>
                      {(Boolean(m.duration) || isNow || inQueue) && (
                        <span className={`mt-0.5 block truncate text-xs ${isNow ? 'text-[var(--coral)]' : 'text-muted-foreground'}`}>
                          {[m.duration ? formatClock(m.duration) : '', isNow ? 'Playing now' : inQueue ? 'In the queue' : ''].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQueue(m)}
                    title={inQueue ? 'In the queue. Add it again' : 'Add to the queue'}
                    aria-label={`Add ${title} to the queue`}
                    className={`sang-icon-btn !h-10 !w-10 shrink-0 ${inQueue ? 'text-[var(--coral)]' : ''}`}
                  >
                    {inQueue ? <ListVideo className="h-5 w-5" /> : <ListPlus className="h-5 w-5" />}
                  </button>
                  <button type="button" onClick={() => onPlay(m)} title={isNow ? `Restart ${title}` : `Play ${title}`} aria-label={isNow ? 'Restart' : 'Play'} className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-foreground text-background active:scale-95">
                    <Play className="ml-0.5 h-[18px] w-[18px]" fill="currentColor" />
                  </button>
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
