// The Library, set out the way YouTube's is: history, playlists (Downloads
// among them), then every video you have, in a playlist or not, newest first.
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Download, Folder, ListVideo, Plus, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { formatClock, tidyTitle, type LibrarySource, type LibrarySummary, type MovieItem, type Visibility } from '@sang/core';
import { api } from '@/lib/api';
import { downloadJobFor } from '@/lib/downloads';
import { isWatched, resumeAt } from '@/lib/watched';
import { itemFromKey, itemsOf, sourceOf, useLibrary, videoRouteId } from '@/lib/media';
import { AddToLibrary } from '@/components/library/AddToLibrary';
import { CoverThumb } from '@/components/library/CoverThumb';
import { coverIcon, everyVideo, filmThumb, levelOf } from '@/components/library/items';
import { PAGE, PageHead } from '@/components/PageHead';
import { Select } from '@/components/ui/primitives';
import { MediaRow } from '@/components/library/MediaRow';
import { MenuButton } from '@/components/library/MenuSheet';
import { NewPlaylistSheet } from '@/components/library/NewPlaylistSheet';
import { useFilms } from '@/components/library/useFilms';
import { useSelect } from '@/components/library/useSelect';
import { ownItem, useMediaMenu, type RecentEntry } from '@/components/library/useMediaMenu';
import { usePlayLauncher } from '@/components/library/usePlayLauncher';
import { LEVEL_LABEL, LEVELS, VisibilityIcon } from '@/components/Visibility';
import { Button } from '@/components/ui/button';

type View = 'all' | 'history' | 'playlists' | 'videos' | 'shared';
type Sort = 'new' | 'az' | 'za';
const FIRST = 12;
const STEP = 100;

export function sortItems<T extends { name?: string }>(list: readonly T[], sort: Sort): T[] {
  if (sort === 'new') return [...list];
  const dir = sort === 'az' ? 1 : -1;
  return [...list].sort((a, b) => dir * (a.name || '').localeCompare(b.name || '', undefined, { numeric: true, sensitivity: 'base' }));
}

const countOf = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export function LibraryPage() {
  const navigate = useNavigate();
  const lib = useLibrary();
  const { launch, sheet: playSheet, saved } = usePlayLauncher();
  const films = useFilms(saved);
  const menu = useMediaMenu(lib);
  const [view, setView] = useState<View>('all');
  const [sort, setSort] = useState<Sort>('new');
  const [adding, setAdding] = useState(false);
  const [making, setMaking] = useState(false);
  const [loose, setLoose] = useState(false);     // only those in no playlist
  const [level, setLevel] = useState<Visibility | ''>('');     // only what's private, unlisted or public
  const [shown, setShown] = useState(STEP);
  // On the page with everything: 12 at first, the rest at Show more.
  const [some, setSome] = useState(FIRST);

  const downloaded = saved.filter((s) => s.pct >= 100).length;
  const all = useMemo(() => everyVideo(lib.videos, lib.playlists, films.movies), [lib.videos, lib.playlists, films.movies]);
  const anyIn = all.some((v) => v.lists?.length) && all.some((v) => !v.lists?.length);
  const only = loose && anyIn;
  const videos = useMemo(
    () => sortItems(all.filter((v) => (!only || !v.lists?.length) && (!level || levelOf(v, lib.playlists) === level)), sort),
    [all, only, level, lib.playlists, sort],
  );
  const watchedNow = (s: LibrarySource) => isWatched(films.look(s).pct);
  const select = useSelect({ lib, videos, isWatched: watchedNow });
  const playlists = useMemo(() => sortItems(lib.playlists.filter((l) => !level || l.visibility === level), sort), [lib.playlists, level, sort]);
  const shared = lib.shared.filter((s) => !level || s.visibility === level);
  const sortable = all.length > 5 || lib.playlists.length > 5;

  // Continue watching, newest first: each entry as an item, with the film it names.
  const history = films.recent.flatMap((r) => {
    const film = films.byPath.get(r.movie) || films.movies.find((m) => m.convertedTo === r.movie);
    const known = itemFromKey(r.movie);
    const title = (known && ownItem(lib, known)?.name) || r.title || film?.name;     // as they call it now
    if (!film && (!title || !['youtube', 'driveFile', 'link'].includes(itemFromKey(r.movie)?.type || ''))) return [];
    return [{ r, film, title: tidyTitle(title || '') || title || 'Video' }];
  });

  // PC folders no playlist follows (their playlist was deleted): each can be one again.
  const pcFolders = (lib.canManage && lib.data?.folders || []).filter((f) => !lib.playlists.some((l) => itemsOf(l).some((s) => s.type === 'folder' && s.id === f.id)));
  const addFolder = async (f: { id: string; name: string }) => {
    try {
      lib.refresh(await api.createLibrary({ name: f.name, add: { folder: f.id } }));
      toast.success(`${f.name} added`);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'That didn’t work');
    }
  };

  const openMenu = (item: LibrarySource, pick = false) => {
    const l = films.look(item);
    menu.openMenu({
      item,
      job: l.job,
      savedPct: l.savedPct,
      play: l.path ? () => launch(l.path!, l.name, l.pos) : undefined,
      convert: l.convert,
      ...(l.folder ? {} : { watched: isWatched(l.pct) }),
      ...(pick ? { select: () => select.start(item) } : {}),
    });
  };

  const row = (s: LibrarySource, i: number, pick = false) => {
    const l = films.look(s);
    const lists = (s.lists || []).map((id) => lib.playlists.find((p) => p.id === id)?.name).filter(Boolean);
    return (
      <MediaRow
        key={s.mediaId || s.key || `${i}`}
        name={l.name}
        sub={
          <>
            {l.failing ? <span className="text-[var(--warn)]">{l.sub}</span> : l.sub}
            {s.by ? ` · by ${s.by}` : ''}
            {lists.length > 0 && <span className="block truncate">In {lists.length === 1 ? lists[0] : `${lists.length} playlists`}</span>}
            {!lists.length && s.visibility && s.visibility !== 'private' && (
              <span className="flex items-center gap-1"><VisibilityIcon level={s.visibility} className="h-3 w-3" /> {LEVEL_LABEL[s.visibility]}</span>
            )}
          </>
        }
        thumbs={l.thumbs}
        icon={coverIcon(s.type)}
        badge={l.badge}
        pct={l.pct}
        onOpen={l.path ? () => launch(l.path!, l.name, l.pos) : undefined}
        detailsId={videoRouteId(s, lib)}
        onMore={() => openMenu(s, pick)}
        {...(pick ? select.row(s) : {})}
      />
    );
  };

  const historyCard = ({ r, film, title }: { r: RecentEntry; film?: MovieItem; title: string }) => {
    const item = itemFromKey(r.movie, title);
    const detailsId = item ? videoRouteId(item, lib) : null;
    const src = film ? filmThumb(film) : item?.thumb || null;
    const dur = film?.duration || r.duration || 0;
    const job = film ? downloadJobFor(film, title) : item?.type === 'driveFile' ? { movie: r.movie, title } : null;
    const play = () => launch(film?.playable === false && film.convertedTo ? film.convertedTo : r.movie, title, resumeAt(r.pos, dur));
    return (
      <div key={r.movie} className="group w-full min-w-0">
        <button type="button" onClick={play} aria-label={`Play ${title}`} className="block w-full cursor-pointer">
          <CoverThumb srcs={src ? [src] : []} name={title} icon={item ? coverIcon(item.type) : 'film'} badge={dur ? formatClock(dur) : undefined} pct={dur ? r.pos / dur : 0} small className="!rounded-lg" />
        </button>
        <div className="mt-1.5 flex items-start">
          <button type="button" onClick={play} tabIndex={-1} className="min-w-0 flex-1 text-left cursor-pointer">
            <span className="line-clamp-2 text-[13px] font-medium leading-[18px]">{title}</span>
            <span className="block truncate text-xs text-muted-foreground">{r.pos > 5 ? `At ${formatClock(r.pos)}` : ''}</span>
          </button>
          {detailsId && (
            <Link
              to="/video/$id"
              params={{ id: detailsId }}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Details for ${title}`}
              title="Video details"
              className="sang-icon-btn -mt-1 !h-8 !w-8 shrink-0 text-muted-foreground"
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          )}
          <MenuButton
            name={title}
            className="-mr-1.5 -mt-1 !h-8 !w-8"
            onClick={() => menu.openMenu({ item: item || { key: r.movie, id: r.movie, type: 'film', name: title }, recent: { ...r, title }, play, job, savedPct: job ? films.savedPct(job.movie) : 0, watched: isWatched(dur ? r.pos / dur : 0) })}
          />
        </div>
      </div>
    );
  };

  const playlistCard = (l: LibrarySummary) => {
    const items = itemsOf(l);
    const source = sourceOf(l);
    const looks = items.slice(0, 4).map((s) => films.look(s, l.id));
    const n = source ? looks[0]!.films.length || source.count || 0 : items.length;
    return (
      <Link key={l.id} to="/playlist/$id" params={{ id: l.id }} className="group block min-w-0">
        <PlaylistCover thumbs={looks.flatMap((x) => x.thumbs.slice(0, 1))} name={l.name} badge={countOf(n, 'video')} />
        <span className="mt-2 block truncate text-[14px] font-medium leading-5">{l.name}</span>
        <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
          {l.visibility && <VisibilityIcon level={l.visibility} className="h-3 w-3 shrink-0" />}
          {source ? { drive: 'Google Drive', ytPlaylist: 'YouTube', zip: 'Zip file', folder: 'PC folder' }[source.type || ''] : l.visibility ? LEVEL_LABEL[l.visibility] : 'Playlist'}
          {l.by ? ` · by ${l.by}` : ''}
        </span>
      </Link>
    );
  };

  const chips: Array<[View, string]> = [
    ['all', 'All'],
    ...(history.length ? [['history', 'History'] as [View, string]] : []),
    ['playlists', 'Playlists'],
    ['videos', 'Videos'],
    ...(lib.shared.length ? [['shared', 'Shared with you'] as [View, string]] : []),
  ];
  const show = (v: View) => view === 'all' || view === v;
  const strip = view === 'all' ? 'sang-shelf' : 'sang-tiles';
  const videosShown = view === 'all' ? some : shown;
  const shownVideos = videos.slice(0, videosShown);

  return (
    <div className={PAGE}>
      <PageHead title="Library">
        {lib.canManage && <Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add link</Button>}
      </PageHead>

      <div className="mb-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-2.5 overflow-x-auto no-scrollbar px-3 sm:flex-1 sm:px-0">
          {chips.map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => { select.clear(); setView(v); }}
              className={`h-8 shrink-0 rounded-lg px-3 text-sm font-medium cursor-pointer transition-colors ${
                view === v ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)] text-foreground hover:bg-[var(--chip-hover)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* On a phone, a line of their own: beside the tabs they’d be off the edge. */}
        <div className="flex shrink-0 items-center gap-2.5 px-3 empty:hidden sm:px-0">
          {lib.hosted && view !== 'history' && (
            <Select aria-label="Who can see it" value={level} onChange={(e) => { select.clear(); setLevel(e.target.value as Visibility | ''); }}>
              <option value="">Any level</option>
              {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
            </Select>
          )}
          {sortable && (
            <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="new">Newest</option>
              <option value="az">A to Z</option>
              <option value="za">Z to A</option>
            </Select>
          )}
        </div>
      </div>

      {/* What was watched has no level, so it isn't among the private, unlisted or public. */}
      {show('history') && history.length > 0 && (view === 'history' || !level) && (
        <Section title="History" more={view === 'all' ? () => setView('history') : undefined}>
          <div className={strip}>{history.map(historyCard)}</div>
        </Section>
      )}

      {show('playlists') && (
        <Section
          title="Playlists"
          more={view === 'all' && playlists.length > 3 ? () => setView('playlists') : undefined}
          action={lib.canManage ? (
            <button type="button" onClick={() => setMaking(true)} className="sang-chip-btn !h-8 !text-[13px]">
              <Plus className="h-4 w-4" /> <span>New playlist</span>
            </button>
          ) : null}
          after={pcFolders.length > 0 && (
            <div className="mx-3 mt-3 flex flex-wrap gap-2 sm:mx-0">
              {pcFolders.map((f) => (
                <button key={f.id} type="button" onClick={() => void addFolder(f)} className="sang-chip-btn !h-8 !text-[13px]">
                  <Folder className="h-4 w-4" /> <span>Add PC folder: {f.name}</span>
                </button>
              ))}
            </div>
          )}
        >
          {/* Downloads comes first, as YouTube has it: what's on this device. */}
          <div className={strip}>
            {!level && (
              <Link to="/saved" className="group block min-w-0">
                <span className="sang-stack">
                  <span className="sang-thumb !rounded-lg grid place-items-center" style={{ ['--h' as string]: 150 }}>
                    <Download className="h-8 w-8 text-white" />
                  </span>
                </span>
                <span className="mt-2 block truncate text-[14px] font-medium leading-5">Downloads</span>
                <span className="block truncate text-xs text-muted-foreground">{countOf(downloaded, 'video')} on this device</span>
              </Link>
            )}
            {playlists.map(playlistCard)}
          </div>
          {level && !playlists.length && <p className="mx-3 text-sm text-muted-foreground sm:mx-0">No {level} playlists.</p>}
        </Section>
      )}

      {show('videos') && (
        <Section
          title="Videos"
          count={videos.length}
          action={anyIn ? (
            <button
              type="button"
              aria-pressed={only}
              onClick={() => setLoose((v) => !v)}
              className={`h-8 rounded-lg px-3 text-[13px] font-medium cursor-pointer ${only ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)] hover:bg-[var(--chip-hover)]'}`}
            >
              Not in a playlist
            </button>
          ) : null}
          more={view === 'all' && videos.length > FIRST ? () => setView('videos') : undefined}
        >
          {lib.isLoading ? (
            <p className="mx-3 text-sm text-muted-foreground sm:mx-0">Loading…</p>
          ) : videos.length === 0 ? (
            <div className="mx-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:mx-0">
              {level ? `No ${level} videos${only ? ' outside playlists' : ''}.` : <>Every link you play and every video you watch shows up here. You can also use Add link.</>}
            </div>
          ) : (
            <>
              <div className="grid gap-x-4 xl:grid-cols-2">{shownVideos.map((s, i) => row(s, i, true))}</div>
              {videos.length > videosShown && <ShowMore left={videos.length - videosShown} onClick={() => (view === 'all' ? setSome : setShown)((n) => n + STEP)} />}
            </>
          )}
        </Section>
      )}

      {show('shared') && (view === 'shared' || shared.length > 0) && (
        <Section title="Shared with you" count={shared.length} id="shared-media">
          <div className="grid gap-x-4 xl:grid-cols-2">{shared.map((s, i) => row(s, i))}</div>
          {!shared.length && <p className="mx-3 text-sm text-muted-foreground sm:mx-0">Nothing {level} here.</p>}
        </Section>
      )}

      <AddToLibrary open={adding} onClose={() => setAdding(false)} />
      <NewPlaylistSheet
        open={making}
        onClose={() => setMaking(false)}
        hosted={lib.hosted}
        videos={all}
        onCreate={async (name, items, level) => {
          const id = await lib.create(name, items, level);
          setMaking(false);
          toast.success(`${name} made`);
          void navigate({ to: '/playlist/$id', params: { id } });
        }}
      />
      {select.ui}
      {menu.sheets}
      {playSheet}
    </div>
  );
}

/** The rest of a long list, a part at a time. */
export function ShowMore({ left, onClick }: { left: number; onClick: () => void }) {
  return (
    <div className="mt-3 text-center">
      <button type="button" onClick={onClick} className="sang-chip-btn">Show more ({left} left)</button>
    </div>
  );
}

function Section({ title, count, more, action, after, id, children }: { title: string; count?: number; more?: () => void; action?: ReactNode; after?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="mb-8 scroll-mt-20">
      <div className="mx-3 mb-3 flex items-center gap-2.5 sm:mx-0">
        <h2 className="text-[20px] font-bold leading-7">{title}</h2>
        {count ? <small className="text-sm text-muted-foreground">{count}</small> : null}
        <span className="flex-1" />
        {action}
        {more && (
          <button type="button" onClick={more} aria-label={`View all ${title.toLowerCase()}`} className="sang-chip-btn !h-8 !text-[13px]">View all</button>
        )}
      </div>
      {children}
      {after}
    </section>
  );
}

/** A playlist's cover: its first pictures, over the edges of a small stack. */
export function PlaylistCover({ thumbs, name, badge, className = '' }: { thumbs: string[]; name: string; badge?: string; className?: string }) {
  return (
    <span className={`sang-stack ${className}`}>
      <span className="relative block">
        <CoverThumb srcs={thumbs.slice(0, 1)} name={name} icon="film" small className="!rounded-lg" />
        {badge && (
          <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white">
            <ListVideo className="h-3 w-3" /> {badge}
          </span>
        )}
      </span>
    </span>
  );
}
