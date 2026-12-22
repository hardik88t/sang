import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Cloud,
  Download,
  Film,
  Folder,
  FolderOpen,
  Link2,
  ListPlus,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Tv,
  User,
  Users,
  Wand2,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  epLabel,
  formatClock,
  nameHue,
  parseItem,
  tidyTitle,
  type MovieItem,
  type LibrarySource,
  type RoomSummary,
} from '@sang/core';
import { api } from '@/lib/api';
import { useLibrary } from '@/lib/media';
import { roomSocket } from '@/lib/roomSocket';
import { listSavedFilms, type SavedFilmEntry } from '@/lib/saver';
import { cancelDownloads, downloadAll, downloadJobFor, downloadsSupported, useDownloads, type DownloadJob } from '@/lib/downloads';
import { DownloadButton } from '@/components/DownloadButton';
import { useShell } from '@/components/ShellContext';
import { Avatar } from '@/components/Avatar';
import { LEVEL_LABEL, VisibilityIcon } from '@/components/Visibility';
import { Button } from '@/components/ui/button';
import { Banner, Sheet } from '@/components/ui/primitives';

interface ParsedFilm {
  movie: MovieItem;
  playPath: string | null;
  title: string;
  show: string | null;
  season: number;
  episode: number;
  libs: string[];
  hidden: boolean;
  rel?: string;
}

type ShelfCard =
  | { kind: 'col'; key: string; name: string; eps: ParsedFilm[]; next: ParsedFilm; note: string }
  | { kind: 'film'; key: string; film: ParsedFilm };

interface Shelf {
  id: string;
  name: string;
  cards: ShelfCard[];
}

interface RecentEntry {
  movie: string;
  pos: number;
  title?: string;
}

function Thumb({
  src,
  name,
  badge,
  live,
  pct,
  overlay,
}: {
  src?: string | null;
  name: string;
  badge?: string;
  live?: boolean;
  pct?: number;
  overlay?: ReactNode;
}) {
  const [imgErr, setImgErr] = useState(false);
  const h = nameHue(name);
  const initial = [...(name || '?').trim()][0] || '?';

  return (
    <div className="sang-thumb" style={{ ['--h' as string]: h }}>
      <span className="absolute inset-0 grid place-items-center text-[clamp(30px,5vw,52px)] font-bold uppercase text-white/85 select-none">
        {initial}
      </span>
      {src && !imgErr && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setImgErr(true)}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      )}
      {badge && (
        <span
          className={`absolute bottom-2 right-2 flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium leading-[18px] tabular-nums text-white ${
            live ? 'bg-[var(--live)] uppercase tracking-wide' : 'bg-black/80'
          }`}
        >
          {live && <Users className="h-3.5 w-3.5" />}
          {badge}
        </span>
      )}
      {pct && pct > 0 ? (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/35">
          <div className="h-full bg-[var(--bar)]" style={{ width: `${Math.min(100, Math.max(3, pct * 100))}%` }} />
        </div>
      ) : null}
      {overlay}
    </div>
  );
}

function CardSkeletonGrid() {
  return (
    <div className="sang-grid">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="space-y-3 animate-pulse">
          <div className="aspect-video rounded-[12px] max-[520px]:rounded-none bg-[var(--chip)]" />
          <div className="flex gap-3 px-3 sm:px-0">
            <div className="h-9 w-9 shrink-0 rounded-full bg-[var(--chip)]" />
            <div className="flex-1 space-y-2 py-0.5">
              <div className="h-4 w-3/4 rounded bg-[var(--chip)]" />
              <div className="h-3 w-1/2 rounded bg-[var(--chip)]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { searchQuery, setNewRoomOpen, activeShow, setActiveShow, mini } = useShell();
  const mine = useLibrary();

  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'convert'>('all');
  const [pickMovie, setPickMovie] = useState<{ path: string; title: string; pos?: number; libs?: string[] } | null>(null);
  const [showSheet, setShowSheet] = useState<{ name: string; episodes: ParsedFilm[]; next: ParsedFilm } | null>(null);
  const [savedList, setSavedList] = useState<SavedFilmEntry[]>([]);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const downloads = useDownloads();

  // Listed again each time a download finishes, so its card shows Saved.
  useEffect(() => {
    void listSavedFilms().then(setSavedList).catch(() => {});
  }, [downloads.finished]);

  useEffect(() => {
    const onNet = () => setOffline(!navigator.onLine);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    return () => {
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
    };
  }, []);

  const savedByKey = useMemo(() => {
    const map = new Map<string, SavedFilmEntry>();
    for (const s of savedList) {
      if (s.movie) map.set(s.movie, s);
      map.set(s.path, s);
    }
    return map;
  }, [savedList]);

  const savedEntryFor = (path: string | null) => {
    if (!path) return undefined;
    return savedByKey.get(path) || savedList.find((s) => s.path.includes(encodeURIComponent(path)));
  };
  const savedPctOf = (job: DownloadJob | null) => (job ? savedEntryFor(job.movie)?.pct ?? 0 : 0);

  // "Download all" for a library or a folder: every film that can be saved and isn't yet.
  const downloadJobs = (films: ParsedFilm[]) => {
    const seen = new Set<string>();
    const out: DownloadJob[] = [];
    for (const f of films) {
      const job = downloadJobFor(f.movie, f.title);
      if (!job || seen.has(job.movie) || savedPctOf(job) >= 100) continue;
      seen.add(job.movie);
      out.push(job);
    }
    return out;
  };
  const downloadAllButton = (films: ParsedFilm[], label: string) => {
    const jobs = downloadJobs(films);
    const active = films
      .map((f) => downloadJobFor(f.movie, f.title)?.movie)
      .filter((m): m is string => Boolean(m) && ['queued', 'downloading'].includes(downloads.items.get(m!)?.state || ''));
    if (!downloadsSupported() || (!jobs.length && !active.length)) return null;
    if (active.length) {
      return (
        <button
          type="button"
          onClick={() => cancelDownloads(active)}
          title={`Stop the ${active.length} ${active.length === 1 ? 'download' : 'downloads'} from ${label} (what’s downloaded stays)`}
          className="sang-chip-btn !h-8 !text-[13px]"
        >
          <X className="h-4 w-4" />
          <span>Cancel downloads ({active.length})</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => void downloadAll(jobs, label)}
        title={`Save ${jobs.length} ${jobs.length === 1 ? 'film' : 'films'} on this device, one at a time, to watch offline`}
        className="sang-chip-btn !h-8 !text-[13px]"
      >
        <Download className="h-4 w-4" />
        <span>Download all</span>
      </button>
    );
  };

  const { data: rooms = [], isLoading: roomsLoading } = useQuery({
    queryKey: ['rooms'],
    queryFn: () => api.rooms(),
    refetchInterval: 10_000,
  });

  const { data: moviesData, isLoading: moviesLoading } = useQuery({
    queryKey: ['movies'],
    queryFn: () => api.movies(),
    staleTime: 20_000,
  });

  const { data: libData } = useQuery({
    queryKey: ['libraries'],
    queryFn: () => api.libraries(),
    staleTime: 30_000,
  });

  const convertMut = useMutation({
    mutationFn: (path: string) => api.convertMovie(path),
    onSuccess: () => {
      toast.success('Added to conversion queue');
      void qc.invalidateQueries({ queryKey: ['movies'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const refreshLibMut = useMutation({
    mutationFn: (id: string) => api.refreshLibrary(id),
    onSuccess: () => {
      toast.success('Playlist refreshed');
      void qc.invalidateQueries({ queryKey: ['movies'] });
      void qc.invalidateQueries({ queryKey: ['libraries'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const libraries = libData?.libraries || moviesData?.libraries || [];
  const recent = (moviesData?.recent || []) as RecentEntry[];
  const activeLib: { id: string; name: string } | null = activeShow === 'lib:@mine'
    ? { id: '@mine', name: 'Your videos' }
    : activeShow === 'lib:@shared'
      ? { id: '@shared', name: 'Shared with you' }
    : activeShow.startsWith('lib:')
      ? libraries.find((l) => `lib:${l.id}` === activeShow) || null
      : null;

  const posOf = (path: string | null) => (path ? recent.find((r) => r.movie === path) : undefined);
  const progressOf = (it: ParsedFilm) => {
    const r = posOf(it.movie.path) || posOf(it.playPath);
    const d = it.movie.duration;
    return r && d ? r.pos / d : 0;
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredRooms = useMemo(() => {
    const sorted = [...rooms].sort((a, b) => (b.people || 0) - (a.people || 0));
    if (!q) return sorted;
    return sorted.filter((r) =>
      `${r.name} ${r.watching || ''} ${r.names.join(' ')}`.toLowerCase().includes(q),
    );
  }, [rooms, q]);

  // Every film, with its place in a playlist (or in no playlist).
  const allMovies = useMemo(() => [...(moviesData?.movies || []), ...mine.movies], [moviesData, mine.movies]);
  const copies = useMemo(() => new Set(allMovies.filter((m) => m.convertedTo).map((m) => m.convertedTo!)), [allMovies]);
  const toParsed = (m: MovieItem, rel: string, libs: string[]): ParsedFilm => {
    const info = parseItem(m.name, rel);
    const playPath = m.playable || m.drive || m.yt || m.link ? m.path : m.convertedTo || null;
    return { movie: m, playPath, title: info.title, show: info.show, season: info.season ?? 0, episode: info.episode ?? 0, libs, hidden: false, rel };
  };

  // One entry per film (its first place shown), for Continue watching.
  const parsedItems = useMemo<ParsedFilm[]>(() => {
    const out: ParsedFilm[] = [];
    const seen = new Set<string>();
    for (const m of allMovies) {
      if (copies.has(m.path) || seen.has(m.path)) continue;
      const shown = (m.in || [{ lib: '', rel: m.path }]).filter((w) => !w.hidden);
      if (!shown.length) continue;
      seen.add(m.path);
      out.push(toParsed(m, shown[0]!.rel, shown.map((w) => w.lib).filter(Boolean)));
    }
    return out;
  }, [allMovies, copies]);

  const hasUnconverted = useMemo(() => parsedItems.some((i) => !i.playPath), [parsedItems]);

  const applyStatusFilter = (it: ParsedFilm) => {
    if (statusFilter === 'ready') return Boolean(it.playPath);
    if (statusFilter === 'convert') return !it.playPath;
    return true;
  };

  // "S1 E5" for episodes, else the video's place in its folder.
  const epTag = (e: ParsedFilm, i: number) => (e.season || e.episode ? epLabel(e.season, e.episode) : `#${i + 1}`);
  const byEpisode = (a: ParsedFilm, b: ParsedFilm) =>
    a.season - b.season || a.episode - b.episode || (a.rel || a.title).localeCompare(b.rel || b.title, undefined, { numeric: true });

  // Where to carry on in a folder: the next one after the last watched.
  const nextUp = (eps: ParsedFilm[]) => {
    const playedIdx = recent
      .map((r) => eps.findIndex((e) => e.movie.path === r.movie || e.playPath === r.movie))
      .find((i) => i >= 0);
    let next = eps[0]!;
    let note = `${eps.length} videos`;
    if (playedIdx !== undefined) {
      const e = eps[playedIdx]!;
      const r = posOf(e.movie.path) || posOf(e.playPath);
      const done = Boolean(e.movie.duration && r && r.pos > e.movie.duration - 120);
      next = done && eps[playedIdx + 1] ? eps[playedIdx + 1]! : e;
      note = `${done && eps[playedIdx + 1] ? 'Up next' : 'Continue'}: ${epTag(next, eps.indexOf(next))}`;
    }
    return { next, note };
  };

  // One shelf per playlist, then your videos in no playlist. A folder shows as
  // one card that opens its videos; any other item is a card of its own, in order.
  const shelves = useMemo<Shelf[]>(() => {
    const buckets = new Map<string, { order: string[]; cols: Map<string, { name: string; eps: ParsedFilm[] }>; films: Map<string, ParsedFilm> }>();
    for (const m of allMovies) {
      if (copies.has(m.path)) continue;
      for (const w of m.in || []) {
        if (w.hidden) continue;
        const lib = w.lib || '';
        if (!buckets.has(lib)) buckets.set(lib, { order: [], cols: new Map(), films: new Map() });
        const b = buckets.get(lib)!;
        const p = toParsed(m, w.rel, [lib]);
        if (!applyStatusFilter(p)) continue;
        if (w.col) {
          if (!b.cols.has(w.col)) { b.cols.set(w.col, { name: w.colName || 'Folder', eps: [] }); b.order.push(`c:${w.col}`); }
          b.cols.get(w.col)!.eps.push(p);
        } else if (!b.films.has(m.path)) {
          b.films.set(m.path, p);
          b.order.push(`f:${m.path}`);
        }
      }
    }
    const order = [...libraries.map((l) => ({ id: l.id, name: l.name })), { id: '@mine', name: 'Your videos' }, { id: '@shared', name: 'Shared with you' }];
    for (const id of buckets.keys()) if (!order.some((o) => o.id === id)) order.push({ id, name: 'Playlist' });
    return order
      .filter((o) => buckets.has(o.id))
      .map((o) => {
        const b = buckets.get(o.id)!;
        const cards: ShelfCard[] = b.order.map((k): ShelfCard => {
          if (k.startsWith('f:')) {
            const film = b.films.get(k.slice(2))!;
            return { kind: 'film', key: `${o.id}|${k}`, film };
          }
          const c = b.cols.get(k.slice(2))!;
          const eps = [...c.eps].sort(byEpisode);
          if (eps.length === 1) return { kind: 'film', key: `${o.id}|${k}`, film: eps[0]! };
          const { next, note } = nextUp(eps);
          return { kind: 'col', key: `${o.id}|${k}`, name: c.name, eps, next, note };
        });
        const matched = q
          ? cards.filter((cd) =>
              (cd.kind === 'col' ? `${cd.name} ${cd.eps.map((e) => e.title).join(' ')}` : `${cd.film.title} ${cd.film.movie.path}`)
                .toLowerCase()
                .includes(q),
            )
          : cards;
        return { id: o.id, name: o.name, cards: matched };
      })
      .filter((s) => s.cards.length > 0);
  }, [allMovies, copies, libraries, recent, statusFilter, q]);

  const continueList = useMemo(() => {
    const byPath = new Map<string, ParsedFilm>();
    for (const it of parsedItems) {
      byPath.set(it.movie.path, it);
      if (it.playPath) byPath.set(it.playPath, it);
    }
    const out: Array<{ key: string; path: string; title: string; thumb: string | null; badge: string; pct: number; sub: string; isShow: boolean; pos: number; libs?: string[]; job: DownloadJob | null }> = [];
    for (const r of recent) {
      if (out.length >= 8) break;
      const it = byPath.get(r.movie);
      if (it) {
        const d = it.movie.duration;
        if (d && r.pos > d - 120) continue;
        const title = it.show ? `${it.show} · ${epLabel(it.season, it.episode)}` : it.title;
        if (q && !title.toLowerCase().includes(q)) continue;
        out.push({
          key: r.movie,
          path: it.playPath || it.movie.path,
          title,
          thumb: it.movie.thumb || `/thumb/${encodeURIComponent(it.movie.path)}`,
          badge: d ? formatClock(d) : '',
          pct: d ? r.pos / d : 0,
          sub: d ? `${formatClock(r.pos)} of ${formatClock(d)}` : formatClock(r.pos),
          isShow: Boolean(it.show),
          pos: r.pos,
          libs: it.libs,
          job: downloadJobFor(it.movie, title),
        });
      } else if (/^(yt|drive):/.test(r.movie) && r.title) {
        if (q && !r.title.toLowerCase().includes(q)) continue;
        const yt = r.movie.startsWith('yt:') ? r.movie.slice(3) : null;
        out.push({
          key: r.movie,
          path: r.movie,
          title: r.title,
          thumb: yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : null,
          badge: r.pos ? formatClock(r.pos) : '',
          pct: 0,
          sub: yt ? 'YouTube' : 'Google Drive',
          isShow: false,
          pos: r.pos,
          job: yt ? null : { movie: r.movie, title: r.title },
        });
      }
    }
    return out;
  }, [recent, parsedItems, q]);

  // Context-Aware Play Rule + Ephemeral Watch-on-Play + Offline Solo launch!
  const startEphemeralWatch = async (path: string, title: string, t?: number) => {
    try {
      const created = await api.createRoom({ name: (title.trim() || 'Watch party').slice(0, 20), ephemeral: true });
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      void navigate({
        to: '/r/$roomId',
        params: { roomId: created.id },
        search: { play: path, ...(t ? { t } : {}) },
      });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const launchFilm = (path: string, title: string, pos?: number, fromLibs?: string[]) => {
    const t = pos && pos > 30 ? Math.floor(pos) : undefined;
    const saved = savedEntryFor(path);

    // 100% Offline: play cached copy directly in Solo Player with zero WebSocket!
    if (offline) {
      if (saved) {
        void navigate({ to: '/solo', search: { src: saved.path, movie: path, title, ...(t ? { t } : {}) } });
      } else {
        toast.info('You are offline — only downloaded films can play right now.');
      }
      return;
    }

    // Context-aware when minimized inside an active Watch -> NEVER hijack! Offer '+ Add to Up Next' first!
    if (mini) {
      setPickMovie({ path, title, pos, libs: fromLibs });
      return;
    }

    const eligible = rooms.filter((r) => {
      if (r.locked && !r.access) return false;
      // Never straight into a public room of someone else's that you haven't been in.
      return r.mine !== false || Boolean(r.joined);
    });

    const lastId = localStorage.getItem('wp-last-room');
    const candidate = eligible.find((r) => r.id === lastId) || (eligible.length === 1 ? eligible[0] : null);
    const occupiedOnOther = Boolean(
      candidate && candidate.people > 0 && candidate.watching && candidate.watching !== path,
    );

    if (candidate && !occupiedOnOther) {
      void navigate({
        to: '/r/$roomId',
        params: { roomId: candidate.id },
        search: { play: path, ...(t ? { t } : {}) },
      });
      return;
    }

    if (eligible.length === 0) {
      void startEphemeralWatch(path, title, t);
      return;
    }

    setPickMovie({ path, title, pos, libs: fromLibs });
  };

  const describeRoom = (r: RoomSummary) => {
    if (r.locked && !r.access) {
      return r.people ? `${r.people} ${r.people === 1 ? 'person' : 'people'} inside` : 'Nobody here';
    }
    if (r.watching) return `${r.playing ? 'Watching' : 'Paused on'} ${tidyTitle(r.watching)}`;
    return r.names.length ? r.names.join(', ') : 'Nobody here';
  };

  const showRooms = !activeLib && (activeShow === 'all' || activeShow === 'rooms');
  const showContinue = !activeLib && (activeShow === 'all' || activeShow === 'continue') && continueList.length > 0;
  // On the whole Home, your videos leave out those already under Continue
  // watching just above, and stop at a dozen: the Library has them all.
  const inContinue = new Set(continueList.map((c) => c.path));
  const homeShelves = shelves.flatMap((s) => {
    if (s.id !== '@mine' || q) return [s];
    const cards = s.cards.filter((cd) => cd.kind === 'col' || !inContinue.has(cd.film.playPath || cd.film.movie.path)).slice(0, 12);
    return cards.length ? [{ ...s, cards }] : [];
  });
  const visibleShelves = activeLib ? shelves.filter((s) => s.id === activeLib.id) : activeShow === 'all' ? homeShelves : [];
  const liveCount = rooms.filter((r) => r.people > 0).length;

  const nothingMatches =
    Boolean(q) &&
    filteredRooms.length === 0 &&
    continueList.length === 0 &&
    shelves.length === 0;

  return (
    <div className="px-0 sm:px-3 md:px-6 pb-8">
      {offline && (
        <div className="mx-3 sm:mx-0 mt-2">
          <Banner
            tone="warn"
            action={
              <Link to="/saved" className="rounded-full bg-[var(--chip-on)] px-3 py-1 text-xs font-semibold text-[var(--chip-on-text)]">
                Downloads ({savedList.length})
              </Link>
            }
          >
            <span className="inline-flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5" /> You’re offline — downloaded films play on this device.
            </span>
          </Banner>
        </div>
      )}

      {/* Sticky Filter Chips bar — smart non-duplicating filters (mobile section pills + desktop library/status filters) */}
      <div className="sticky top-14 z-20 flex gap-2.5 overflow-x-auto no-scrollbar bg-background px-3 md:px-0 py-3">
        {/* Mobile-only quick section tabs (since desktop already has the left guide sidebar) */}
        <div className="flex gap-2.5 md:hidden">
          {[
            ['all', 'All'],
            ['rooms', 'Rooms'],
            ...(continueList.length ? [['continue', 'Continue']] : []),
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setActiveShow(k!)}
              aria-pressed={activeShow === k}
              className={`h-8 shrink-0 rounded-lg px-3 text-sm font-medium cursor-pointer transition-colors ${
                activeShow === k
                  ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]'
                  : 'bg-[var(--chip)] text-foreground hover:bg-[var(--chip-hover)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Desktop filter chips: status + library quick filters (zero sidebar duplication!) */}
        <div className="hidden md:flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setActiveShow('all');
              setStatusFilter('all');
            }}
            aria-pressed={activeShow === 'all' && statusFilter === 'all'}
            className={`h-8 shrink-0 rounded-lg px-3 text-sm font-medium cursor-pointer transition-colors ${
              activeShow === 'all' && statusFilter === 'all'
                ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]'
                : 'bg-[var(--chip)] text-foreground hover:bg-[var(--chip-hover)]'
            }`}
          >
            All
          </button>

          {hasUnconverted && (
            <>
              <button
                type="button"
                onClick={() => setStatusFilter((s) => (s === 'ready' ? 'all' : 'ready'))}
                aria-pressed={statusFilter === 'ready'}
                className={`h-8 shrink-0 rounded-lg px-3 text-sm font-medium cursor-pointer transition-colors ${
                  statusFilter === 'ready'
                    ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]'
                    : 'bg-[var(--chip)] text-foreground hover:bg-[var(--chip-hover)]'
                }`}
              >
                Ready to play
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter((s) => (s === 'convert' ? 'all' : 'convert'))}
                aria-pressed={statusFilter === 'convert'}
                className={`h-8 shrink-0 rounded-lg px-3 text-sm font-medium cursor-pointer transition-colors ${
                  statusFilter === 'convert'
                    ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]'
                    : 'bg-[var(--chip)] text-foreground hover:bg-[var(--chip-hover)]'
                }`}
              >
                Needs converting
              </button>
            </>
          )}
        </div>

        {/* Playlist quick-filter pills, then your videos */}
        {[...libraries, ...(shelves.some((s) => s.id === '@mine') ? [{ id: '@mine', name: 'Your videos', sources: [] as LibrarySource[] }] : []),
          ...(shelves.some((s) => s.id === '@shared') ? [{ id: '@shared', name: 'Shared with you', sources: [] as LibrarySource[] }] : [])]
          .map((lib) => {
          const isDrive = Array.isArray(lib.sources) && lib.sources.some((s) => s.type === 'drive' || s.drive);
          const Icon = isDrive ? Cloud : Folder;
          const active = activeShow === `lib:${lib.id}`;
          return (
            <button
              key={lib.id}
              type="button"
              onClick={() => setActiveShow(active ? 'all' : `lib:${lib.id}`)}
              aria-pressed={active}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]'
                  : 'bg-[var(--chip)] text-foreground hover:bg-[var(--chip-hover)]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{lib.name}</span>
            </button>
          );
        })}
      </div>

      {/* Individual Library header when a library chip is active */}
      {activeLib && (
        <section className="mx-3 sm:mx-0 mb-6 mt-2 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[26px] font-bold leading-tight">{activeLib.name}</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {(() => { const n = visibleShelves[0]?.cards.length ?? 0; return `${n} ${n === 1 ? 'item' : 'items'}`; })()}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {libraries.some((l) => l.id === activeLib.id && l.mine !== false) && (
              <button
                type="button"
                onClick={() => refreshLibMut.mutate(activeLib.id)}
                disabled={refreshLibMut.isPending}
                className="sang-chip-btn !h-8 !text-[13px]"
              >
                <RefreshCw className={`h-4 w-4 ${refreshLibMut.isPending ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
            {downloadAllButton(
              (visibleShelves[0]?.cards || []).flatMap((cd) => (cd.kind === 'col' ? cd.eps : [cd.film])),
              activeLib.name,
            )}
            {activeLib.id.startsWith('@') ? (
              <Link to="/library" className="sang-chip-btn !h-8 !text-[13px]">Open Library</Link>
            ) : (
              <Link to="/playlist/$id" params={{ id: activeLib.id }} className="sang-chip-btn !h-8 !text-[13px]">Open playlist</Link>
            )}
          </div>
        </section>
      )}

      {/* ROOMS SHELF — exact docs/home.png visual parity */}
      {showRooms && (
        <section className="mb-10 mt-2">
          <div className="mx-3 sm:mx-0 mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-[20px] font-bold leading-7">Rooms</h2>
              {liveCount > 0 && <small className="text-sm text-muted-foreground">{liveCount} live</small>}
            </div>
            <button
              type="button"
              onClick={() => setNewRoomOpen(true)}
              title="Make a new room"
              className="hidden md:inline-flex sang-chip-btn !h-8 !px-3 !text-[13px]"
            >
              <Plus className="h-4 w-4" />
              <span>New room</span>
            </button>
          </div>

          {roomsLoading ? (
            <CardSkeletonGrid />
          ) : filteredRooms.length === 0 ? (
            !q && (
              <div className="mx-3 sm:mx-0 py-10 text-center text-muted-foreground">
                <p className="mb-4 text-[15px]">
                  No rooms yet. A room is a link: everyone in it watches the same moment.
                </p>
                <Button onClick={() => setNewRoomOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Make the first one
                </Button>
              </div>
            )
          ) : (
            <div className={activeShow === 'all' ? 'sang-grid sang-rooms-carousel' : 'sang-grid'}>
              {filteredRooms.map((r) => {
                const isMiniHere = mini?.roomId === r.id;
                const people = Math.max(r.people || 0, isMiniHere ? 1 : 0);
                const playing = Boolean(r.playing || (isMiniHere && mini?.playing));
                const live = people > 0;
                const names = r.names.length ? r.names : isMiniHere && mini?.userName ? [mini.userName] : [];
                const effectiveRoom: RoomSummary = isMiniHere
                  ? { ...r, people, playing, names, watching: r.watching || mini?.title || null }
                  : r;
                const badge = live
                  ? playing
                    ? `Live · ${people}`
                    : `${people} here`
                  : 'Empty';
                return (
                  <Link
                    key={r.id}
                    to="/r/$roomId"
                    params={{ roomId: r.id }}
                    className={activeShow === 'all' ? 'sang-card sang-room-carousel-card group' : 'sang-card group'}
                  >
                    <Thumb src={r.thumb} name={r.name} badge={badge} live={live && playing} />
                    <div className="flex gap-3 min-w-0 px-3 sm:px-0">
                      <Avatar kind="room" name={r.name} size="md" />
                      <div className="min-w-0 flex-1">
                        <h3 className="m-0 mb-0.5 line-clamp-2 text-[16px] font-medium leading-[22px]">
                          {r.name}
                          {r.locked && <Lock className="ml-1.5 inline h-3.5 w-3.5 text-muted-foreground" />}
                          {r.visibility && (
                            <span title={`${LEVEL_LABEL[r.visibility]}${r.by ? ` · by ${r.by}` : ''}`} className="ml-1.5 inline-block text-muted-foreground">
                              <VisibilityIcon level={r.visibility} className="inline h-3.5 w-3.5" />
                              <span className="sr-only">{LEVEL_LABEL[r.visibility]}</span>
                            </span>
                          )}
                        </h3>
                        {effectiveRoom.watching && (
                          <p className="m-0 truncate text-[14px] leading-5 text-muted-foreground">
                            {names.length ? names.join(', ') : 'Nobody here'}
                          </p>
                        )}
                        <p className="m-0 truncate text-[14px] leading-5 text-muted-foreground">
                          {describeRoom(effectiveRoom)}
                        </p>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* CONTINUE WATCHING SHELF — exact docs/home.png visual parity */}
      {showContinue && (
        <section className="mb-10">
          <div className="mx-3 sm:mx-0 mb-4 flex items-center gap-3">
            <h2 className="text-[20px] font-bold leading-7">Continue watching</h2>
          </div>
          <div className="sang-grid">
            {continueList.map((c) => (
              <div
                key={c.key}
                role="button"
                tabIndex={0}
                onClick={() => launchFilm(c.path, c.title, c.pos, c.libs)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    launchFilm(c.path, c.title, c.pos, c.libs);
                  }
                }}
                className="sang-card group"
              >
                <Thumb
                  src={c.thumb}
                  name={c.title}
                  badge={savedPctOf(c.job) >= 100 ? `✓ Downloaded${c.badge ? ` · ${c.badge}` : ''}` : c.badge}
                  pct={c.pct}
                  overlay={<DownloadButton job={c.job} savedPct={savedPctOf(c.job)} />}
                />
                <div className="flex gap-3 min-w-0 px-3 sm:px-0">
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white"
                    style={{ background: `hsl(${nameHue(c.title)} 45% 42%)` }}
                  >
                    {c.isShow ? <Tv className="h-5 w-5" /> : c.path.startsWith('yt:') ? <Play className="h-5 w-5" /> : c.path.startsWith('drive:') ? <Link2 className="h-5 w-5" /> : <Film className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="m-0 mb-0.5 line-clamp-2 text-[16px] font-medium leading-[22px]">{c.title}</h3>
                    <p className="m-0 truncate text-[14px] leading-5 text-muted-foreground">{c.sub}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* One shelf per playlist, then your videos */}
      {moviesLoading && shelves.length === 0 && !activeShow.startsWith('lib:') && activeShow === 'all' && (
        <section className="mb-10"><CardSkeletonGrid /></section>
      )}
      {visibleShelves.map((shelf) => (
        <section key={shelf.id} className="mb-10">
          {!activeLib && (
            <div className="mx-3 sm:mx-0 mb-4 flex items-center gap-3">
              <h2 className="text-[20px] font-bold leading-7">{shelf.name}</h2>
              <small className="text-sm text-muted-foreground">{shelves.find((s) => s.id === shelf.id)?.cards.length}</small>
              <span className="flex-1" />
              {shelf.id.startsWith('@') ? (
                <Link to="/library" className="sang-chip-btn !h-8 !text-[13px]">Open</Link>
              ) : (
                <Link to="/playlist/$id" params={{ id: shelf.id }} className="sang-chip-btn !h-8 !text-[13px]">Open</Link>
              )}
            </div>
          )}
          <div className="sang-grid">
            {shelf.cards.map((cd) => {
              if (cd.kind === 'col') {
                return (
                  <div
                    key={cd.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => setShowSheet({ name: cd.name, episodes: cd.eps, next: cd.next })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setShowSheet({ name: cd.name, episodes: cd.eps, next: cd.next });
                      }
                    }}
                    className="sang-card group"
                  >
                    <Thumb
                      src={cd.next.movie.thumb || `/thumb/${encodeURIComponent(cd.next.movie.path)}`}
                      name={cd.name}
                      badge={`${cd.eps.length} videos`}
                      pct={progressOf(cd.next)}
                    />
                    <div className="flex gap-3 min-w-0 px-3 sm:px-0">
                      <span
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white"
                        style={{ background: `hsl(${nameHue(cd.name)} 45% 42%)` }}
                      >
                        <FolderOpen className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="m-0 mb-0.5 line-clamp-2 text-[16px] font-medium leading-[22px]">{cd.name}</h3>
                        <p className="m-0 truncate text-[14px] leading-5 text-muted-foreground">{cd.note}</p>
                      </div>
                    </div>
                  </div>
                );
              }
              const it = cd.film;
              const job = it.movie.job;
              const play = () => {
                if (it.playPath) launchFilm(it.playPath, it.title, posOf(it.playPath)?.pos, it.libs);
                else convertMut.mutate(it.movie.path);
              };
              const Icon = it.movie.yt ? Youtube : it.movie.link ? Link2 : it.movie.drive ? Cloud : Film;
              const dlJob = downloadJobFor(it.movie, it.title);
              return (
                <div
                  key={cd.key}
                  role="button"
                  tabIndex={0}
                  onClick={play}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      play();
                    }
                  }}
                  className="sang-card group"
                >
                  <Thumb
                    src={it.movie.thumb === null ? null : it.movie.thumb || `/thumb/${encodeURIComponent(it.movie.path)}`}
                    name={it.title}
                    badge={
                      savedEntryFor(it.playPath || it.movie.path)?.pct === 100
                        ? `✓ Downloaded${it.movie.duration ? ` · ${formatClock(it.movie.duration)}` : ''}`
                        : it.movie.duration
                          ? formatClock(it.movie.duration)
                          : ''
                    }
                    pct={progressOf(it)}
                    overlay={<DownloadButton job={dlJob} savedPct={savedPctOf(dlJob)} />}
                  />
                  <div className="flex gap-3 min-w-0 px-3 sm:px-0">
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white"
                      style={{ background: `hsl(${nameHue(it.title)} 45% 42%)` }}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="m-0 mb-0.5 line-clamp-2 text-[16px] font-medium leading-[22px]">{it.title}</h3>
                      {job?.state === 'running' ? (
                        <p className="m-0 text-[13px] text-[var(--warn)]">Converting · {Math.floor(job.pct || 0)}%</p>
                      ) : job?.state === 'queued' ? (
                        <p className="m-0 text-[13px] text-[var(--warn)]">Waiting to convert</p>
                      ) : !it.playPath ? (
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-[13px] text-[var(--warn)]">Needs converting</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              convertMut.mutate(it.movie.path);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--chip)] px-2.5 py-0.5 text-xs font-medium hover:bg-[var(--chip-hover)] cursor-pointer"
                          >
                            <Wand2 className="h-3 w-3" /> Convert
                          </button>
                        </div>
                      ) : (
                        <p className="m-0 truncate text-[14px] leading-5 text-muted-foreground">
                          {it.movie.yt ? 'YouTube' : it.movie.link ? 'Video link' : it.movie.drive ? 'Google Drive' : 'On the PC'}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {activeShow === 'all' && !moviesLoading && shelves.length === 0 && !q && (
        <div className="mx-3 sm:mx-0 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Nothing to watch yet. <Link to="/library" className="font-medium text-[var(--link)] hover:underline">Add a Drive folder, YouTube video or any video link</Link>.
        </div>
      )}

      {nothingMatches && (
        <div className="py-12 text-center text-muted-foreground">
          <p className="text-[16px]">Nothing matches “{searchQuery}”.</p>
        </div>
      )}

      {/* Show Episode Picker Sheet */}
      <Sheet
        open={Boolean(showSheet)}
        onClose={() => setShowSheet(null)}
        title={showSheet?.name}
        subtitle={`${showSheet?.episodes.length ?? 0} videos`}
      >
        {showSheet && (
          <div className="space-y-3 px-5 pb-4">
            {(() => {
              const all = downloadAllButton(showSheet.episodes, showSheet.name);
              return all && <div className="flex justify-end">{all}</div>;
            })()}
            <Button
              className="w-full"
              onClick={() => {
                const ep = showSheet.next;
                const p = ep.playPath || ep.movie.path;
                setShowSheet(null);
                launchFilm(p, `${showSheet.name} · ${epTag(ep, showSheet.episodes.indexOf(ep))}`, posOf(p)?.pos, ep.libs);
              }}
            >
              <Play className="h-4 w-4" />
              Continue {epTag(showSheet.next, showSheet.episodes.indexOf(showSheet.next))}
            </Button>

            <div className="divide-y divide-border/60 rounded-xl border border-border overflow-hidden">
              {showSheet.episodes.map((ep) => {
                const p = ep.playPath || ep.movie.path;
                const isNext = p === (showSheet.next.playPath || showSheet.next.movie.path);
                const epJob = downloadJobFor(ep.movie, ep.title);
                return (
                  <div key={ep.movie.path} className={`flex items-center pr-2 ${isNext ? 'bg-[var(--chip)]' : ''}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSheet(null);
                        launchFilm(p, `${showSheet.name} · ${epTag(ep, showSheet.episodes.indexOf(ep))}`, posOf(p)?.pos, ep.libs);
                      }}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[var(--hover)] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">
                          <span className="mr-2 font-mono text-xs text-muted-foreground">
                            {epTag(ep, showSheet.episodes.indexOf(ep))}
                          </span>
                          {ep.title}
                        </div>
                        {ep.movie.duration ? (
                          <div className="text-xs text-muted-foreground">{formatClock(ep.movie.duration)}</div>
                        ) : null}
                      </div>
                      <Play className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </button>
                    <DownloadButton job={epJob} savedPct={savedPctOf(epJob)} variant="row" />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Sheet>

      {/* Context-Aware Watch / Room Picker Sheet (Safe '+ Add to Up Next' default when minimized!) */}
      <Sheet
        open={Boolean(pickMovie)}
        onClose={() => setPickMovie(null)}
        title={mini ? `Currently in ${mini.roomName}` : 'How would you like to watch?'}
        subtitle={pickMovie?.title}
      >
        {pickMovie && (
          <div className="space-y-2 px-5 pb-4">
            {mini ? (
              <>
                <Button
                  className="w-full justify-start"
                  onClick={() => {
                    roomSocket.send({
                      type: 'queue-add',
                      movie: pickMovie.path,
                      title: pickMovie.title,
                    });
                    toast.success(`Added "${pickMovie.title}" to Up Next in ${mini.roomName}`);
                    setPickMovie(null);
                  }}
                >
                  <ListPlus className="h-4 w-4" />
                  Add to Up Next (doesn’t interrupt friends)
                </Button>
                <Button
                  variant="secondary"
                  className="w-full justify-start"
                  onClick={() => {
                    const target = pickMovie;
                    const rid = mini.roomId;
                    setPickMovie(null);
                    void navigate({
                      to: '/r/$roomId',
                      params: { roomId: rid },
                      search: {
                        play: target.path,
                        ...(target.pos && target.pos > 30 ? { t: Math.floor(target.pos) } : {}),
                      },
                    });
                  }}
                >
                  <Play className="h-4 w-4" />
                  Play now for everyone in {mini.roomName}
                </Button>
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => {
                    const target = pickMovie;
                    setPickMovie(null);
                    void startEphemeralWatch(
                      target.path,
                      target.title,
                      target.pos && target.pos > 30 ? Math.floor(target.pos) : undefined,
                    );
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Start a separate Watch
                </Button>
              </>
            ) : (
              <div className="-mx-5">
                <button
                  type="button"
                  onClick={() => {
                    const target = pickMovie;
                    setPickMovie(null);
                    void startEphemeralWatch(
                      target.path,
                      target.title,
                      target.pos && target.pos > 30 ? Math.floor(target.pos) : undefined,
                    );
                  }}
                  className="flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--chip-on)] text-[var(--chip-on-text)]">
                    <Play className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-medium">Start new Watch Together</div>
                    <div className="text-xs text-muted-foreground">Instant live watch — auto-clears when empty</div>
                  </div>
                </button>

                {savedEntryFor(pickMovie.path) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = pickMovie;
                      const sv = savedEntryFor(target.path)!;
                      setPickMovie(null);
                      void navigate({
                        to: '/solo',
                        search: {
                          src: sv.path,
                          movie: target.path,
                          title: target.title,
                          ...(target.pos && target.pos > 30 ? { t: Math.floor(target.pos) } : {}),
                        },
                      });
                    }}
                    className="flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok)]">
                      <User className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium">Watch solo (downloaded)</div>
                      <div className="text-xs text-muted-foreground">Instant local playback · no room needed</div>
                    </div>
                  </button>
                )}

                {rooms
                  .filter((r) => !r.locked || r.access)
                  .map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        const target = pickMovie;
                        setPickMovie(null);
                        void navigate({
                          to: '/r/$roomId',
                          params: { roomId: r.id },
                          search: {
                            play: target.path,
                            ...(target.pos && target.pos > 30 ? { t: Math.floor(target.pos) } : {}),
                          },
                        });
                      }}
                      className="flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
                    >
                      <Avatar kind="room" name={r.name} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] font-medium">{r.name}</div>
                        <div className="truncate text-xs text-muted-foreground">{describeRoom(r)}</div>
                      </div>
                      {r.people > 0 && (
                        <span className="rounded bg-[var(--live)] px-1.5 py-0.5 text-[11px] font-medium text-white">
                          {r.people} live
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
