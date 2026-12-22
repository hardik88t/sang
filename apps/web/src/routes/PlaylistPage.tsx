// One playlist, the way YouTube shows one: its cover, Play all and Shuffle,
// then its videos in order. In one of your own, drag a video by its handle to
// move it; ⋮ takes it out (it stays in the Library). An imported one shows what
// its Drive folder, YouTube playlist or PC folder holds, and changes only there.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, ExternalLink, GripVertical, Link2, ListPlus, Pencil, Play, RefreshCw, Shuffle, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { LibrariesResponse, LibrarySource } from '@sang/core';
import { api } from '@/lib/api';
import { itemsOf, refOf, sourceOf, useLibrary } from '@/lib/media';
import { shuffled } from '@/lib/playAll';
import { AddToLibrary } from '@/components/library/AddToLibrary';
import { CopyPlaylistSheet } from '@/components/library/CopyPlaylistSheet';
import { coverIcon, everyVideo, partialNote, playlistRows } from '@/components/library/items';
import { MediaRow } from '@/components/library/MediaRow';
import { MenuButton, MenuSheet, type MenuAction } from '@/components/library/MenuSheet';
import { VideoPicker } from '@/components/library/NewPlaylistSheet';
import { useFilms } from '@/components/library/useFilms';
import { useMediaMenu } from '@/components/library/useMediaMenu';
import { usePlayLauncher } from '@/components/library/usePlayLauncher';
import { LEVEL_LABEL, shareLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';
import { PlaylistCover, ShowMore } from './LibraryPage';

const STEP = 100;
const FROM = { drive: 'Google Drive folder', ytPlaylist: 'YouTube playlist', folder: 'PC folder' } as const;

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
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const dragRef = useRef<{ id: number; from: number; over: number } | null>(null);

  const list = lib.playlists.find((l) => l.id === id);
  if (!list) {
    return (
      <div className="px-4 py-10 text-center text-sm text-muted-foreground md:px-6">
        <p className="mb-4">{lib.isLoading ? 'Loading…' : 'There’s no playlist here, or it’s private.'}</p>
        {!lib.isLoading && <Link to="/library" className="sang-chip-btn">Go to your Library</Link>}
      </div>
    );
  }

  const items = itemsOf(list);
  const source = sourceOf(list);
  const mine = Boolean(list.mine && !source);         // a list of their own, so it can be changed here
  const rows = playlistRows(items, films.movies, id);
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

  // One video opened from here: the ones after it are the queue.
  const playFrom = (path: string, title: string, pos?: number) => {
    const rest = order.slice(order.findIndex((x) => x.path === path) + 1);
    launch(path, title, pos, rest.map((x) => ({ path: x.path, title: x.title })), list.name);
  };

  // Shown moved at once; the server's answer settles it.
  const move = (from: number, to: number) => {
    const s = items[from];
    if (!s || from === to || to < 0 || to >= items.length) return;
    const next = moved(items, from, to);
    qc.setQueryData<LibrariesResponse>(['libraries'], (d) => d && { ...d, libraries: d.libraries.map((l) => (l.id === id ? { ...l, items: next, sources: next } : l)) });
    void attempt(async () => lib.refresh(await api.updateLibrary(id, { move: { media: s.mediaId || s.key || '', to } }))).then((ok) => { if (!ok) lib.refresh(); });
  };

  const onDragMove = (e: PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    for (const row of document.querySelectorAll<HTMLElement>('[data-playlist-row]')) {
      const r = row.getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY <= r.bottom) {
        const over = Number(row.dataset.playlistRow);
        if (over !== d.over) {
          d.over = over;
          setDrag({ from: d.from, over });
        }
        break;
      }
    }
  };
  const onDragEnd = (e: PointerEvent, keep: boolean) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    dragRef.current = null;
    setDrag(null);
    if (keep) move(d.from, d.over);
  };

  const handle = (i: number, name: string) => (
    <span
      role="button"
      tabIndex={0}
      aria-label={`Move ${name}: drag, or press the up and down arrows`}
      title="Drag to move"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { id: e.pointerId, from: i, over: i };
        setDrag({ from: i, over: i });
      }}
      onPointerMove={onDragMove}
      onPointerUp={(e) => onDragEnd(e, true)}
      onPointerCancel={(e) => onDragEnd(e, false)}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
      }}
      className="-ml-2 grid h-11 w-8 shrink-0 cursor-grab touch-none select-none place-items-center text-muted-foreground"
    >
      <GripVertical className="h-5 w-5" />
    </span>
  );

  const refresh = () => void attempt(async () => lib.refresh(await api.refreshLibrary(id)), 'Up to date');
  const actions: MenuAction[] = [
    ...(list.mine
      ? [
          { label: 'Rename', icon: Pencil, onClick: () => setRenaming(list.name) },
          ...(mine ? [{ label: 'Add a link', icon: Link2, onClick: () => setLinking(true) }] : []),
          ...(items.some((s) => s.type === 'drive' || s.type === 'ytPlaylist') ? [{ label: 'Refresh', icon: RefreshCw, onClick: refresh }] : []),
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
      <header className="mx-3 mb-4 sm:mx-0 lg:sticky lg:top-20 lg:w-[320px] lg:shrink-0">
        <Link to="/library" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Library
        </Link>
        <div className="mx-auto max-w-[260px] sm:mx-0 lg:max-w-none">
          <PlaylistCover thumbs={cover} name={list.name} />
        </div>
        <div className="mt-3 flex items-start gap-1">
          <h1 className="min-w-0 flex-1 break-words text-[24px] font-bold leading-tight">{list.name}</h1>
          {actions.length > 0 && <MenuButton name={list.name} onClick={() => setMore(true)} />}
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
          {list.by && <span>by {list.by} ·</span>}
          <span>{rows.length} {rows.length === 1 ? 'video' : 'videos'}</span>
        </p>
        {source && (
          <p className="mt-1 text-xs text-muted-foreground">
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
            {rows.slice(0, shown).map((r) => {
              const s = r.item;
              const l = films.look(s, id);
              const play = r.path ? () => playFrom(r.path!, r.title, l.pos) : undefined;
              const target = drag && drag.over === r.at && drag.from !== r.at;
              return (
                <div
                  key={refOf(s)}
                  data-playlist-row={r.at}
                  className={`${drag?.from === r.at ? 'opacity-50' : ''} ${target ? (drag.over < drag.from ? 'shadow-[0_-2px_0_var(--link)]' : 'shadow-[0_2px_0_var(--link)]') : ''}`}
                >
                  <MediaRow
                    name={r.title}
                    sub={l.sub}
                    thumbs={l.thumbs}
                    icon={coverIcon(s.type)}
                    badge={l.badge}
                    pct={l.pct}
                    onOpen={play}
                    onMore={() => menu.openMenu({ item: s, playlist: list, job: l.job, savedPct: l.savedPct, play, convert: l.convert })}
                    before={mine && items.length > 1 && !r.fromSource ? handle(r.at, r.title) : null}
                  />
                </div>
              );
            })}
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
      {menu.sheets}
      {playSheet}
    </div>
  );
}
