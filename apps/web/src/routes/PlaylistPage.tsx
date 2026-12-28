// One playlist, the way YouTube shows one: its cover, Play all and Shuffle,
// then its videos in order. In one of your own, drag a video by its handle to
// move it; ⋮ takes it out (it stays in the Library). An imported one shows what
// its Drive folder, YouTube playlist or PC folder holds, and changes only there.
import { useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, ExternalLink, Link2, ListPlus, Pencil, Play, RefreshCw, Shuffle, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { LibrariesResponse, LibrarySource } from '@sang/core';
import { api } from '@/lib/api';
import { itemsOf, refOf, sourceOf, useLibrary, videoRouteId } from '@/lib/media';
import { isWatched } from '@/lib/watched';
import { useRowDrag } from '@/lib/useRowDrag';
import { queueFrom, shuffled } from '@/lib/playAll';
import { RowHandle } from '@/components/RowHandle';
import { AddToLibrary } from '@/components/library/AddToLibrary';
import { CopyPlaylistSheet } from '@/components/library/CopyPlaylistSheet';
import { coverIcon, everyVideo, partialNote, playlistRows } from '@/components/library/items';
import { MediaRow } from '@/components/library/MediaRow';
import { MenuButton, MenuSheet, type MenuAction } from '@/components/library/MenuSheet';
import { VideoPicker } from '@/components/library/NewPlaylistSheet';
import { useFilms } from '@/components/library/useFilms';
import { useSelect } from '@/components/library/useSelect';
import { useMediaMenu } from '@/components/library/useMediaMenu';
import { usePlayLauncher } from '@/components/library/usePlayLauncher';
import { LEVEL_LABEL, shareLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';
import { PlaylistCover, ShowMore } from './LibraryPage';

const STEP = 100;
const FROM = { drive: 'Google Drive folder', ytPlaylist: 'YouTube playlist', zip: 'zip file', folder: 'PC folder' } as const;

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work');

export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [it] = out.splice(from, 1);
  if (it !== undefined) out.splice(to, 0, it);
  return out;
}

export function PlaylistPage({ id }: { id: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const lib = useLibrary();
  const { launch, sheet: playSheet, saved } = usePlayLauncher();
  const films = useFilms(saved);
  const menu = useMediaMenu(lib);
  const [copying, setCopying] = useState(false);
  const [shown, setShown] = useState(STEP);
  const [more, setMore] = useState(false);
  const [levelOpen, setLevelOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [linking, setLinking] = useState(false);
  const [picking, setPicking] = useState<LibrarySource[] | null>(null);
  const [busy, setBusy] = useState(false);
  const rowsRef = useRef<HTMLDivElement>(null);
  const moveRef = useRef<(from: number, to: number) => void>(() => {});
  const list = lib.playlists.find((l) => l.id === id);
  const items = list ? itemsOf(list) : [];
  const rows = playlistRows(items, films.movies, id);
  const select = useSelect({ lib, videos: rows.map((r) => r.item), playlist: list, isWatched: (s) => isWatched(films.look(s, id).pct) });
  const drag = useRowDrag({
    count: Math.min(shown, rows.length),
    row: () => rowsRef.current?.firstElementChild?.getBoundingClientRect().height || 74,
    scroller: () => document.scrollingElement as HTMLElement | null,
    edge: [110, 130], // clear of the bars at the top and bottom
    onMove: (from, to) => moveRef.current(from, to),
  });

  if (!list) {
    return (
      <div className="px-4 py-10 text-center text-sm text-muted-foreground md:px-6">
        <p className="mb-4">{lib.isLoading ? 'Loading…' : 'There’s no playlist here, or it’s private.'}</p>
        {!lib.isLoading && <Link to="/library" className="sang-chip-btn">Go to your Library</Link>}
      </div>
    );
  }

  const source = sourceOf(list);
  const mine = Boolean(list.mine && !source);         // a list of their own, so it can be changed here
  const order = rows.flatMap((r) => (r.path ? [{ path: r.path, title: r.title, movie: r.movie }] : []));
  const cover = rows.slice(0, 4).flatMap((r) => films.look(r.item, id).thumbs);

  const attempt = async (go: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await go();
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const playAll = (shuffle: boolean) => {
    const [first, ...rest] = shuffle ? shuffled(order) : order;
    if (first) launch(first.path, first.title, undefined, rest.map(({ path, title }) => ({ path, title })), list.name);
  };

  // One video opened from here: the ones after it are the queue, and the room is told
  // the whole playlist so its queue can show the earlier ones above the playing video.
  const playFrom = (path: string, title: string, pos?: number) => {
    const rest = queueFrom(order, path);
    launch(path, title, pos, rest.map((x) => ({ path: x.path, title: x.title })), list.name, order.map((x) => ({ path: x.path, title: x.title })));
  };

  // Shown moved at once; the server's answer settles it.
  const move = (from: number, to: number) => {
    const s = items[from];
    if (!s || from === to || to < 0 || to >= items.length) return;
    const next = moved(items, from, to);
    qc.setQueryData<LibrariesResponse>(['libraries'], (d) => d && { ...d, libraries: d.libraries.map((l) => (l.id === id ? { ...l, items: next, sources: next } : l)) });
    void attempt(async () => lib.refresh(await api.updateLibrary(id, { move: { media: s.mediaId || s.key || '', to } }))).then((ok) => { if (!ok) lib.refresh(); });
  };

  moveRef.current = (from, to) => { if (rows[from] && rows[to]) move(rows[from].at, rows[to].at); };

  const refresh = () => void attempt(async () => lib.refresh(await api.refreshLibrary(id)), 'Up to date');
  const actions: MenuAction[] = [
    ...(list.mine
      ? [
          { label: 'Rename', icon: Pencil, onClick: () => setRenaming(list.name) },
          ...(mine ? [{ label: 'Add a link', icon: Link2, onClick: () => setLinking(true) }] : []),
          ...(items.some((s) => s.type === 'drive' || s.type === 'ytPlaylist' || s.type === 'zip') ? [{ label: 'Refresh', icon: RefreshCw, onClick: refresh }] : []),
        ]
      : []),
    ...(lib.canManage && rows.length > 0 ? [{ label: 'Save all to a playlist', icon: Copy, onClick: () => setCopying(true) }] : []),
    ...(list.mine
      ? [
          { label: 'Delete playlist', icon: Trash2, danger: true, onClick: () => setDeleting(true) },
        ]
      : []),
    ...(list.visibility === 'unlisted' && list.owned === false
      ? [{ label: 'Take off my list', sub: 'Its link puts it back', icon: X, onClick: () => void attempt(async () => { lib.refresh(await api.forgetShared('libraries', id)); void navigate({ to: '/library' }); }) }]
      : []),
  ];

  const pickable = everyVideo(lib.videos, lib.playlists, films.movies).filter((v) => !rows.some((r) => refOf(r.item) === refOf(v)));

  return (
    <div className="px-0 pb-8 pt-3 sm:px-3 md:px-6 md:pt-5 lg:flex lg:items-start lg:gap-8">
      <header className="mx-3 mb-3 sm:mx-0 lg:sticky lg:top-20 lg:w-[320px] lg:shrink-0">
        <Link to="/library" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Library
        </Link>
        <div className="flex items-center gap-3 lg:block">
          <div className="w-[150px] shrink-0 sm:w-[220px] lg:w-auto">
            <PlaylistCover thumbs={cover} name={list.name} />
          </div>
          <div className="min-w-0 flex-1 lg:mt-3">
            <div className="flex items-start">
              <h1 className="line-clamp-3 min-w-0 flex-1 break-words text-[20px] font-bold leading-[26px] sm:text-[24px] sm:leading-[30px]">{list.name}</h1>
              {actions.length > 0 && <MenuButton name={list.name} onClick={() => setMore(true)} className="-mr-2 -mt-1" />}
            </div>
            <p className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
              {list.by && <span>by {list.by} · </span>}
              {rows.length} {rows.length === 1 ? 'video' : 'videos'}
            </p>
          </div>
        </div>
        {source && (
          <p className="mt-2 text-[13px] leading-[18px] text-muted-foreground">
            Shows what’s in {source.type === 'folder' && source.missing ? 'a PC folder that’s missing' : source.url ? (
              <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--link)] hover:underline">
                its {FROM[source.type as keyof typeof FROM]} <ExternalLink className="h-3 w-3" />
              </a>
            ) : `its ${FROM[source.type as keyof typeof FROM]}`}
            {list.mine && ', so change it there'}.
          </p>
        )}
        {source?.partial && <p role="note" className="mt-2 rounded-xl bg-[var(--chip)] px-3 py-2 text-xs">{partialNote(source.partial)}</p>}
        <div className="mt-3 flex gap-2">
          <Button className="flex-1" disabled={!order.length} onClick={() => playAll(false)}><Play className="h-4 w-4" /> Play all</Button>
          <Button className="flex-1" variant="secondary" disabled={order.length < 2} onClick={() => playAll(true)}><Shuffle className="h-4 w-4" /> Shuffle</Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {mine && (
            <button type="button" onClick={() => setPicking([])} className="sang-chip-btn">
              <ListPlus className="h-4 w-4" /> <span>Add videos</span>
            </button>
          )}
          {source && source.type !== 'folder' && list.mine && (
            <button type="button" disabled={busy} onClick={refresh} className="sang-chip-btn">
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /> <span>Refresh</span>
            </button>
          )}
          {films.downloadAllButton(order.flatMap((x) => (x.movie ? [x.movie] : [])), list.name)}
          {list.visibility && list.owned && (
            <button type="button" onClick={() => setLevelOpen(true)} title={`Who can see ${list.name}`} className="sang-chip-btn">
              <VisibilityIcon level={list.visibility} /> <span>{LEVEL_LABEL[list.visibility]}</span>
            </button>
          )}
        </div>
      </header>

      <div className="min-w-0 flex-1">
        {rows.length === 0 ? (
          <div className="mx-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:mx-0">
            {source ? 'No videos in it yet.' : `Nothing here yet.${mine ? ' Tap Add videos to pick some from your Library.' : ''}`}
          </div>
        ) : (
          <>
            <div ref={rowsRef} className={drag.dragging >= 0 ? 'select-none' : ''}>
              {rows.slice(0, shown).map((r, i) => {
                const s = r.item;
                const l = films.look(s, id);
                const play = r.path ? () => playFrom(r.path!, r.title, l.pos) : undefined;
                const held = drag.dragging === i;
                const by = drag.shift(i);
                return (
                  <div
                    key={refOf(s)}
                    data-playlist-row={i}
                    style={{ transform: by ? `translateY(${by}px)` : undefined, transition: held || drag.dragging < 0 ? undefined : 'transform 160ms ease-out' }}
                    className={held ? 'relative z-10 rounded-xl bg-[var(--raised)] shadow-[var(--shadow)]' : ''}
                  >
                    <MediaRow
                      fixed
                      name={r.title}
                      sub={l.failing ? <span className="text-[var(--warn)]">{l.sub}</span> : l.sub}
                      thumbs={l.thumbs}
                      icon={coverIcon(s.type)}
                      badge={l.badge}
                      pct={l.pct}
                      onOpen={play}
                      detailsId={videoRouteId(s, lib)}
                      onMore={() => menu.openMenu({ item: s, playlist: list, job: l.job, savedPct: l.savedPct, play, convert: l.convert, watched: isWatched(l.pct), select: () => select.start(s) })}
                      {...select.row(s)}
                      handle={mine && items.length > 1 && !r.fromSource ? <RowHandle name={r.title} index={i} on={drag.handle} /> : null}
                    />
                  </div>
                );
              })}
            </div>
            {rows.length > shown && <ShowMore left={rows.length - shown} onClick={() => setShown((n) => n + STEP)} />}
          </>
        )}
      </div>

      <MenuSheet menu={more ? { title: list.name, actions } : null} onClose={() => setMore(false)} />
      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title="Rename playlist">
        <form
          className="space-y-3 px-5 pb-4"
          onSubmit={(e) => {
            e.preventDefault();
            const name = (renaming || '').trim();
            if (name) void attempt(async () => lib.refresh(await api.updateLibrary(id, { name }))).then((ok) => ok && setRenaming(null));
          }}
        >
          <Input autoFocus value={renaming || ''} maxLength={40} onChange={(e) => setRenaming(e.target.value)} aria-label="Playlist name" />
          <div className="flex justify-end"><Button type="submit" disabled={busy || !(renaming || '').trim()}>Save</Button></div>
        </form>
      </Sheet>
      <Sheet open={deleting} onClose={() => setDeleting(false)} title={`Delete ${list.name}?`}>
        <div className="space-y-4 px-5 pb-4">
          <p className="text-sm text-muted-foreground">
            {source
              ? `The ${FROM[source.type as keyof typeof FROM]} itself isn’t touched, and videos you saved to other playlists stay there.`
              : 'Its videos stay in your Library.'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(false)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void attempt(async () => { await lib.deletePlaylist(list); void navigate({ to: '/library' }); }, 'Playlist deleted')}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </div>
        </div>
      </Sheet>
      <Sheet open={picking !== null} onClose={() => setPicking(null)} title="Add videos" subtitle={`To ${list.name}`} tall={pickable.length > 5}>
        <VideoPicker videos={pickable} picked={picking || []} onChange={setPicking} />
        <div className="sticky bottom-0 flex justify-end border-t border-border bg-popover px-5 py-3">
          <Button
            disabled={!picking?.length || busy}
            onClick={() => void attempt(async () => {
              const { added, left } = await lib.saveTo(list, picking || []);
              toast.success(`Saved ${added} ${added === 1 ? 'video' : 'videos'} to ${list.name}`, left ? { description: `It’s full now: ${left} didn’t fit.` } : undefined);
            }).then((ok) => ok && setPicking(null))}
          >
            {busy ? 'Adding…' : picking?.length ? `Add ${picking.length}` : 'Add'}
          </Button>
        </div>
      </Sheet>
      <AddToLibrary open={linking} onClose={() => setLinking(false)} initialTarget={id} />
      <CopyPlaylistSheet from={copying ? list : null} onClose={() => setCopying(false)} />
      <VisibilitySheet
        open={levelOpen && Boolean(list.visibility)}
        onClose={() => setLevelOpen(false)}
        kind="library"
        name={list.name}
        value={list.visibility ?? 'private'}
        {...(list.share ? { link: shareLink(list.share) } : {})}
        onChange={async (visibility) => lib.refresh(await api.updateLibrary(id, { visibility }))}
      />
      {select.ui}
      {menu.sheets}
      {playSheet}
    </div>
  );
}
