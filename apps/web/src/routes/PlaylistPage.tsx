// One playlist, the way YouTube shows one: its cover, Play all and Shuffle,
// then its videos in order. Drag a video by its handle to move it; ⋮ takes it
// out (it stays in the Library).
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Folder, GripVertical, Link2, ListPlus, Pencil, Play, RefreshCw, Shuffle, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { LibrariesResponse, LibrarySource } from '@sang/core';
import { api } from '@/lib/api';
import { isFolder, itemFromKey, itemsOf, refOf, useLibrary } from '@/lib/media';
import { shuffled } from '@/lib/playAll';
import { AddLinkSheet, MINE, NEW, type AddLinkInput } from '@/components/library/AddLinkSheet';
import { FolderSheet, type FolderView } from '@/components/library/FolderSheet';
import { coverIcon, playOrder } from '@/components/library/items';
import { MediaRow } from '@/components/library/MediaRow';
import { MenuButton, MenuSheet, type MenuAction } from '@/components/library/MenuSheet';
import { VideoPicker } from '@/components/library/NewPlaylistSheet';
import { useFilms } from '@/components/library/useFilms';
import { useMediaMenu } from '@/components/library/useMediaMenu';
import { usePlayLauncher } from '@/components/library/usePlayLauncher';
import { LEVEL_LABEL, shareLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';
import { PlaylistCover } from './LibraryPage';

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
  const [folder, setFolder] = useState<LibrarySource | null>(null);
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
  const order = playOrder(items, films.movies, id);
  const looks = items.map((s) => films.look(s, id));
  const cover = looks.flatMap((l) => l.thumbs.slice(0, 1));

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

  const addLink = async ({ link, title, target, newName }: AddLinkInput) => {
    const add = { link, ...(title ? { title } : {}) };
    if (target === MINE) await lib.add(link, title);
    else if (target === NEW) lib.refresh(await api.createLibrary({ name: newName || 'New playlist', add }));
    else lib.refresh(await api.updateLibrary(target, { add }));
    toast.success(target === MINE ? 'Added to your Library' : 'Saved to the playlist');
  };

  const pcFolders = lib.data?.folders || [];
  const actions: MenuAction[] = [
    ...(list.mine
      ? [
          { label: 'Rename', icon: Pencil, onClick: () => setRenaming(list.name) },
          { label: 'Add a link', icon: Link2, onClick: () => setLinking(true) },
          ...pcFolders
            .filter((f) => !items.some((s) => s.type === 'folder' && s.id === f.id))
            .map((f) => ({ label: `Add PC folder: ${f.name}`, icon: Folder, onClick: () => void attempt(async () => lib.refresh(await api.updateLibrary(id, { add: { folder: f.id } })), 'Folder added') })),
          ...(items.some((s) => s.type === 'drive')
            ? [{ label: 'Refresh Drive folders', icon: RefreshCw, onClick: () => void attempt(async () => lib.refresh(await api.refreshLibrary(id)), 'Drive folders listed again') }]
            : []),
          { label: 'Delete playlist', icon: Trash2, danger: true, onClick: () => setDeleting(true) },
        ]
      : []),
    ...(list.visibility === 'unlisted' && list.owned === false
      ? [{ label: 'Take off my list', sub: 'Its link puts it back', icon: X, onClick: () => void attempt(async () => { lib.refresh(await api.forgetShared('libraries', id)); void navigate({ to: '/library' }); }) }]
      : []),
  ];

  const folderView: FolderView | null = folder
    ? { name: folder.name || 'Folder', libId: id, films: films.look(folder, id).films, drive: folder.type === 'drive', ...(folder.type === 'drive' && folder.url ? { url: folder.url } : {}) }
    : null;
  const pickable = lib.videos.filter((v) => !items.some((s) => refOf(s) === refOf(v)));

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
          <span>{order.length} {order.length === 1 ? 'video' : 'videos'}</span>
        </p>
        <div className="mt-3 flex gap-2">
          <Button className="flex-1" disabled={!order.length} onClick={() => playAll(false)}><Play className="h-4 w-4" /> Play all</Button>
          <Button className="flex-1" variant="secondary" disabled={order.length < 2} onClick={() => playAll(true)}><Shuffle className="h-4 w-4" /> Shuffle</Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {list.mine && (
            <button type="button" onClick={() => setPicking([])} className="sang-chip-btn">
              <ListPlus className="h-4 w-4" /> <span>Add videos</span>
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
        {items.length === 0 ? (
          <div className="mx-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:mx-0">
            Nothing here yet.{list.mine ? ' Tap Add videos to pick some from your Library.' : ''}
          </div>
        ) : (
          items.map((s, i) => {
            const l = looks[i]!;
            const play = l.folder ? () => setFolder(s) : l.path ? () => playFrom(l.path!, l.name, l.pos) : undefined;
            const target = drag && drag.over === i && drag.from !== i;
            return (
              <div
                key={s.mediaId || s.key || i}
                data-playlist-row={i}
                className={`${drag?.from === i ? 'opacity-50' : ''} ${target ? (drag.over < drag.from ? 'shadow-[0_-2px_0_var(--link)]' : 'shadow-[0_2px_0_var(--link)]') : ''}`}
              >
                <MediaRow
                  name={l.name}
                  sub={l.sub}
                  thumbs={l.thumbs}
                  icon={coverIcon(s.type)}
                  badge={l.badge}
                  pct={l.pct}
                  onOpen={s.missing ? undefined : play}
                  onMore={() => menu.openMenu({ item: s, playlist: list, job: l.job, savedPct: l.savedPct, play })}
                  before={list.mine && items.length > 1 ? handle(i, l.name) : null}
                />
              </div>
            );
          })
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
            {lib.hosted ? 'Its videos stay in your Library.' : 'Its videos stay in your Library, and PC folders stay on the PC. A Drive folder has to be added again.'}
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
        <VideoPicker videos={[...pickable.filter((v) => !isFolder(v)), ...pickable.filter(isFolder)]} picked={picking || []} onChange={setPicking} />
        <div className="sticky bottom-0 flex justify-end border-t border-border bg-popover px-5 py-3">
          <Button
            disabled={!picking?.length || busy}
            onClick={() => void attempt(async () => { for (const s of picking || []) await lib.saveTo(list, s); }, `Saved to ${list.name}`).then((ok) => ok && setPicking(null))}
          >
            {busy ? 'Adding…' : picking?.length ? `Add ${picking.length}` : 'Add'}
          </Button>
        </div>
      </Sheet>
      <AddLinkSheet open={linking} onClose={() => setLinking(false)} hosted={lib.hosted} libraries={lib.playlists.filter((l) => l.mine)} initialTarget={id} onAdd={addLink} />
      <VisibilitySheet
        open={levelOpen && Boolean(list.visibility)}
        onClose={() => setLevelOpen(false)}
        kind="library"
        name={list.name}
        value={list.visibility ?? 'private'}
        {...(list.share ? { link: shareLink(list.share) } : {})}
        onChange={async (visibility) => lib.refresh(await api.updateLibrary(id, { visibility }))}
      />
      <FolderSheet
        folder={folderView}
        onClose={() => setFolder(null)}
        onPlay={launch}
        savedPct={films.savedPct}
        posOf={films.posOf}
        downloadAll={folderView ? films.downloadAllButton(folderView.films, folderView.name) : null}
        onMore={lib.canManage && folder?.type === 'drive' ? (r) => { const it = itemFromKey(r.movie.path, r.title); if (it) menu.save(it); } : undefined}
      />
      {menu.sheets}
      {playSheet}
    </div>
  );
}
