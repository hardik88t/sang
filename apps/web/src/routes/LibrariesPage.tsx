import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleStop, Cloud, Download, Folder, FolderOpen, Link2, ListPlus, Pencil, Plus, RefreshCw, Trash2, Youtube, X } from 'lucide-react';
import { formatClock, nameHue, tidyTitle, type LibrariesResponse, type LibrarySource, type MovieItem } from '@sang/core';
import { api, ApiError } from '@/lib/api';
import { mediaAsMovie, useMyMedia } from '@/lib/media';
import { cancelDownloads, downloadAll, downloadJobFor, downloadsSupported, useDownloads, type DownloadJob } from '@/lib/downloads';
import { DownloadButton } from '@/components/DownloadButton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/primitives';
import { CoverThumb, type CoverIcon } from '@/components/library/CoverThumb';
import { FolderSheet, filmThumb, type FolderView } from '@/components/library/FolderSheet';
import { AddLinkSheet, MINE, NEW, type AddLinkInput } from '@/components/library/AddLinkSheet';
import { AddToLibrarySheet } from '@/components/library/AddToLibrarySheet';
import { LEVEL_LABEL, shareLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import { usePlayLauncher } from '@/components/library/usePlayLauncher';
import { toast } from 'sonner';

export function itemLabel(s: LibrarySource): string {
  switch (s.type) {
    case 'drive': return s.count == null ? 'Drive folder' : `Drive folder · ${s.count} ${s.count === 1 ? 'video' : 'videos'}`;
    case 'driveFile': return 'Drive video';
    case 'youtube': return 'YouTube';
    case 'link': return 'Video link';
    case 'folder': return s.missing ? 'PC folder · missing' : `PC folder${s.where ? ` · ${s.where}` : ''}`;
    default: return 'Item';
  }
}

export function ItemIcon({ type, className = 'h-4 w-4' }: { type?: string; className?: string }) {
  if (type === 'drive') return <FolderOpen className={className} />;
  if (type === 'driveFile') return <Cloud className={className} />;
  if (type === 'youtube') return <Youtube className={className} />;
  if (type === 'folder') return <Folder className={className} />;
  return <Link2 className={className} />;
}

const coverIcon = (type?: string): CoverIcon =>
  type === 'drive' || type === 'folder' ? 'folder' : type === 'youtube' ? 'youtube' : type === 'driveFile' ? 'drive' : 'link';

const isFolder = (s: LibrarySource) => s.type === 'drive' || s.type === 'folder';

const errText = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback);

export function LibrariesPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['libraries'], queryFn: () => api.libraries() });
  const mine = useMyMedia();
  const libraries = data?.libraries || [];
  const manageable = libraries.filter((l) => l.mine);
  const { launch, sheet: playSheet, saved } = usePlayLauncher();

  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [openedFolder, setOpenedFolder] = useState<{ s: LibrarySource; libId: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null); // the Add link sheet, with where it puts the link
  const [moving, setMoving] = useState<LibrarySource | null>(null);
  const [levelFor, setLevelFor] = useState<{ kind: 'library' | 'media'; id: string } | null>(null); // whose visibility is being set

  // The films each library (and each item in it) holds, as Home lists them.
  const { data: moviesData } = useQuery({ queryKey: ['movies'], queryFn: () => api.movies(), staleTime: 20_000 });
  const downloads = useDownloads();
  const savedPct = (movie: string) => saved.find((x) => x.movie === movie || x.path === movie)?.pct ?? 0;
  const recent = (moviesData?.recent || []) as Array<{ movie: string; pos: number }>;
  const posOf = (path: string) => recent.find((r) => r.movie === path)?.pos;
  const filmByPath = useMemo(() => new Map((moviesData?.movies || []).map((m) => [m.path, m])), [moviesData]);
  const filmsIn = (libId: string, s?: LibrarySource): MovieItem[] =>
    (moviesData?.movies || []).filter((m) =>
      (m.in || []).some((w) => {
        if (w.lib !== libId || w.hidden) return false;
        if (!s) return true;
        if (w.item) return w.item === s.key || w.item === s.mediaId;
        return Boolean(w.col) && [s.mediaId, `drive:${s.id}`, `folder:${s.id}`].includes(w.col);
      }),
    );
  const jobsOf = (films: MovieItem[]) => {
    const out: DownloadJob[] = [];
    for (const m of films) {
      const job = downloadJobFor(m, tidyTitle(m.name) || m.name);
      if (job && !out.some((j) => j.movie === job.movie)) out.push(job);
    }
    return out;
  };
  // "Download all" for a library or a folder, or "Cancel" while its films download.
  const downloadAllButton = (films: MovieItem[], label: string) => {
    if (!downloadsSupported()) return null;
    const jobs = jobsOf(films);
    const active = jobs.filter((j) => ['queued', 'downloading'].includes(downloads.items.get(j.movie)?.state || '')).map((j) => j.movie);
    const todo = jobs.filter((j) => savedPct(j.movie) < 100);
    if (!active.length && !todo.length) return null;
    const title = active.length
      ? `Stop the ${active.length} ${active.length === 1 ? 'download' : 'downloads'} from ${label} (what’s saved stays)`
      : `Save ${todo.length} ${todo.length === 1 ? 'film' : 'films'} from ${label} on this device, one at a time, to watch offline`;
    const Icon = active.length ? CircleStop : Download;
    return (
      <button
        type="button"
        onClick={() => (active.length ? cancelDownloads(active) : void downloadAll(todo, label))}
        title={title}
        aria-label={title}
        className="sang-chip-btn !h-8 !text-[13px]"
      >
        <Icon className="h-4 w-4" />
        <span>{active.length ? `Cancel (${active.length})` : 'Download all'}</span>
      </button>
    );
  };

  const refresh = (next?: LibrariesResponse) => {
    if (next) qc.setQueryData(['libraries'], next);
    void qc.invalidateQueries({ queryKey: ['libraries'] });
    void qc.invalidateQueries({ queryKey: ['movies'] });
  };

  const arm = (key: string, go: () => void) => {
    if (armed !== key) {
      setArmed(key);
      setTimeout(() => setArmed((v) => (v === key ? null : v)), 3500);
      return;
    }
    setArmed(null);
    go();
  };

  // Errors go back to the Add link sheet, which shows the server's words.
  const addLink = async ({ link, title, target, newName }: AddLinkInput) => {
    const add = { link, ...(title ? { title } : {}) };
    if (target === MINE) await mine.add(link, title);
    else if (target === NEW) refresh(await api.createLibrary({ name: newName || 'New library', add }));
    else refresh(await api.updateLibrary(target, { add }));
    toast.success(target === MINE ? 'Added to Your media' : target === NEW ? 'Library made' : 'Added to the library');
  };

  const libMut = useMutation({
    mutationFn: async (fn: () => Promise<LibrariesResponse>) => refresh(await fn()),
    onError: (e) => toast.error(errText(e, 'That didn’t work')),
  });

  // One of Your media into a library: an existing one, or a new one by name.
  const moveToLibrary = (m: LibrarySource, to: { lib: string } | { newName: string }) => {
    setMoving(null);
    libMut.mutate(async () => {
      const mediaId = mine.hosted ? m.mediaId : undefined;
      const asLink = { link: m.url || m.id || '', ...(m.name ? { title: m.name } : {}) };
      let next: LibrariesResponse;
      if ('lib' in to) {
        next = await api.updateLibrary(to.lib, { add: mediaId ? { media: mediaId } : asLink });
      } else if (mediaId) {
        // A new library takes only links as it's made: make it, then put the item in.
        const before = new Set(libraries.map((l) => l.id));
        const made = await api.createLibrary({ name: to.newName });
        const id = made.libraries.find((l) => !before.has(l.id))?.id;
        if (!id) throw new Error('The library was made, but the item couldn’t be put in it');
        next = await api.updateLibrary(id, { add: { media: mediaId } });
      } else {
        next = await api.createLibrary({ name: to.newName, add: asLink });
      }
      if (!mine.hosted) await mine.remove(m);
      toast.success('Added to the library');
      return next;
    });
  };

  // The open folder's videos, listed from the latest films (so a list that
  // arrives after it's opened still shows).
  const folder: FolderView | null = openedFolder
    ? {
        name: openedFolder.s.name || (openedFolder.s.type === 'drive' ? 'Drive folder' : 'Folder'),
        libId: openedFolder.libId,
        films: filmsIn(openedFolder.libId, openedFolder.s),
        drive: openedFolder.s.type === 'drive',
        ...(openedFolder.s.type === 'drive' && openedFolder.s.url ? { url: openedFolder.s.url } : {}),
      }
    : null;

  const iconBtn = 'sang-icon-btn !h-8 !w-8 shrink-0 text-muted-foreground';
  const stop = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const removeBtn = (armKey: string, label: string, go: () => void) => (
    <button type="button" onClick={stop(() => arm(armKey, go))} aria-label={label} title={armed === armKey ? 'Tap again to remove' : label} className={iconBtn}>
      {armed === armKey ? <Check className="h-4 w-4 text-[var(--bad)]" /> : <X className="h-4 w-4" />}
    </button>
  );

  // One item as a card, in Home's film-card style. A folder opens its videos
  // here; anything else plays.
  const itemCard = (s: LibrarySource, libId: string, actions: ReactNode, key: string) => {
    const name = s.name || s.id || 'Video';
    let cover: ReactNode;
    let open: (() => void) | null = null;
    let sub = itemLabel(s);
    if (isFolder(s)) {
      const films = filmsIn(libId, s);
      const pics = [...new Set(films.map(filmThumb).filter((x): x is string => Boolean(x)))];
      const n = films.length || s.count || 0;
      cover = <CoverThumb srcs={pics} name={name} icon="folder" badge={s.missing ? 'Missing' : `${n} ${n === 1 ? 'video' : 'videos'}`} />;
      if (!s.missing) open = () => setOpenedFolder({ s, libId });
      if (s.type === 'drive') sub = 'Google Drive folder';
    } else {
      const movie = mediaAsMovie(s, libId);
      const film = movie ? filmByPath.get(movie.path) : undefined;
      const src = s.thumb || movie?.thumb || null;
      const dur = film?.duration ? formatClock(film.duration) : undefined;
      const job = movie ? downloadJobFor({ ...movie, ...(film?.size ? { size: film.size } : {}) }, name) : null;
      const pos = movie ? posOf(movie.path) : undefined;
      cover = (
        <CoverThumb
          srcs={src ? [src] : []}
          name={name}
          icon={coverIcon(s.type)}
          badge={job && savedPct(job.movie) >= 100 ? `✓ Saved${dur ? ` · ${dur}` : ''}` : dur}
          pct={pos && film?.duration ? pos / film.duration : 0}
          overlay={<DownloadButton job={job} savedPct={job ? savedPct(job.movie) : 0} />}
        />
      );
      if (movie) open = () => launch(movie.path, name, pos);
    }
    return (
      <div
        key={key}
        role={open ? 'button' : undefined}
        tabIndex={open ? 0 : undefined}
        onClick={open || undefined}
        onKeyDown={(e) => {
          if (open && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            open();
          }
        }}
        className={`sang-card group ${open ? 'cursor-pointer' : ''}`}
      >
        {cover}
        <div className="flex min-w-0 gap-3 px-3 sm:px-0">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white" style={{ background: `hsl(${nameHue(name)} 45% 42%)` }}>
            <ItemIcon type={s.type} className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="m-0 mb-0.5 line-clamp-2 text-[16px] font-medium leading-[22px]">{name}</h3>
            <p className="m-0 truncate text-[14px] leading-5 text-muted-foreground">{sub}</p>
          </div>
          {actions && <div className="-mr-1 flex shrink-0 items-start gap-0.5">{actions}</div>}
        </div>
      </div>
    );
  };

  // Media in no library: its folders first, then the single links.
  const foldersFirst = (list: LibrarySource[]) => [...list.filter(isFolder), ...list.filter((m) => !isFolder(m))];
  const mineSorted = foldersFirst(mine.media);
  // What the visibility sheet is about, from the latest list (so it follows a change).
  const levelOf = levelFor?.kind === 'library' ? libraries.find((l) => l.id === levelFor.id) : mine.media.find((m) => m.mediaId === levelFor?.id);
  const canAdd = Boolean(data?.canManage);
  const empty = !isLoading && libraries.length === 0 && mine.media.length === 0 && mine.shared.length === 0;

  return (
    <div className="px-0 pb-8 pt-5 sm:px-3 md:px-6">
      <div className="mx-3 mb-6 flex flex-wrap items-end justify-between gap-3 sm:mx-0">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-tight">Libraries</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {mine.hosted
              ? 'Drive folders, Drive videos, YouTube videos and any video links. Yours are private until you say otherwise.'
              : 'Drive folders, Drive videos, YouTube videos and any video links. Each room can use some libraries, or all of them.'}
          </p>
        </div>
        {canAdd && (
          <Button onClick={() => setAdding(MINE)}>
            <Plus className="h-4 w-4" /> Add link
          </Button>
        )}
      </div>

      {isLoading && <p className="mx-3 text-sm text-muted-foreground sm:mx-0">Loading libraries…</p>}

      {/* The libraries (bundles of folders and links) first… */}
      {libraries.map((lib) => {
        const items = lib.items || (Array.isArray(lib.sources) ? lib.sources : []);
        return (
          <section key={lib.id} id={`lib-${lib.id}`} className="mb-10 scroll-mt-20">
            <div className="mx-3 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 sm:mx-0">
              {renaming?.id === lib.id ? (
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = renaming.name.trim();
                    if (!name) return;
                    libMut.mutate(() => api.updateLibrary(lib.id, { name }));
                    setRenaming(null);
                  }}
                >
                  <Input className="h-8 w-52" autoFocus value={renaming.name} maxLength={40} onChange={(e) => setRenaming({ id: lib.id, name: e.target.value })} />
                  <Button type="submit" size="sm">Save</Button>
                  <Button type="button" size="sm" variant="secondary" onClick={() => setRenaming(null)}>Cancel</Button>
                </form>
              ) : (
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="truncate text-[20px] font-bold leading-7">{lib.name}</h2>
                  <small className="shrink-0 text-sm text-muted-foreground">{items.length}</small>
                  {lib.mine && (
                    <button type="button" onClick={() => setRenaming({ id: lib.id, name: lib.name })} aria-label={`Rename ${lib.name}`} className={iconBtn}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {lib.by && <small className="shrink-0 text-xs text-muted-foreground">by {lib.by}</small>}
                </div>
              )}
              <span className="flex-1" />
              <div className="flex flex-wrap items-center gap-2">
                {lib.visibility && lib.owned && (
                  <button
                    type="button"
                    onClick={() => setLevelFor({ kind: 'library', id: lib.id })}
                    title={`Who can see ${lib.name}`}
                    className="sang-chip-btn !h-8 !text-[13px]"
                  >
                    <VisibilityIcon level={lib.visibility} />
                    <span>{LEVEL_LABEL[lib.visibility]}</span>
                  </button>
                )}
                {lib.visibility === 'unlisted' && lib.owned === false && (
                  <button
                    type="button"
                    disabled={libMut.isPending}
                    onClick={() => libMut.mutate(() => api.forgetShared('libraries', lib.id))}
                    title="Its link puts it back"
                    className="sang-chip-btn !h-8 !text-[13px]"
                  >
                    <X className="h-4 w-4" />
                    <span>Take off my list</span>
                  </button>
                )}
                {lib.mine && (
                  <button type="button" onClick={() => setAdding(lib.id)} className="sang-chip-btn !h-8 !text-[13px]">
                    <Plus className="h-4 w-4" />
                    <span>Add link</span>
                  </button>
                )}
                {downloadAllButton(filmsIn(lib.id), lib.name)}
                {lib.mine && items.some((i) => i.type === 'drive') && (
                  <button
                    type="button"
                    disabled={libMut.isPending}
                    onClick={() => libMut.mutate(async () => { const r = await api.refreshLibrary(lib.id); toast.success('Drive folders listed again'); return r; })}
                    className="sang-chip-btn !h-8 !text-[13px]"
                  >
                    <RefreshCw className={`h-4 w-4 ${libMut.isPending ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                )}
                {lib.mine && (
                  <Button size="sm" variant="destructive" onClick={() => arm(`lib:${lib.id}`, () => libMut.mutate(async () => { const r = await api.deleteLibrary(lib.id); toast.success('Library deleted'); return r; }))}>
                    <Trash2 className="h-3.5 w-3.5" /> {armed === `lib:${lib.id}` ? 'Sure?' : 'Delete'}
                  </Button>
                )}
              </div>
            </div>

            {items.length === 0 ? (
              <div className="mx-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:mx-0">
                Nothing here yet.{lib.mine ? ' Use Add link, or add one of Your media to it.' : ''}
              </div>
            ) : (
              <div className="sang-grid">
                {items.map((s, idx) => {
                  const key = s.key || s.mediaId || `${idx}`;
                  const actions = lib.mine
                    ? removeBtn(`item:${lib.id}:${key}`, `Remove ${s.name || 'this'} from ${lib.name}`, () =>
                        libMut.mutate(() => api.updateLibrary(lib.id, { remove: s.mediaId || s.key || '' })))
                    : null;
                  return itemCard(s, lib.id, actions, key);
                })}
              </div>
            )}

            {lib.mine && data?.folders && data.folders.length > 0 && (
              <div className="mx-3 mt-4 flex items-center gap-2 sm:mx-0">
                <Folder className="h-4 w-4 text-muted-foreground" />
                <select
                  aria-label={`Add a PC folder to ${lib.name}`}
                  value=""
                  onChange={(e) => e.target.value !== '' && libMut.mutate(() => api.updateLibrary(lib.id, { add: { folder: e.target.value === '.' ? '' : e.target.value } }))}
                  className="h-8 rounded-lg border border-[var(--input-line)] bg-[var(--input)] px-2 text-xs text-foreground"
                >
                  <option value="">Add a PC folder…</option>
                  {data.folders.map((f) => <option key={f.id} value={f.id || '.'}>{f.name}</option>)}
                </select>
              </div>
            )}
          </section>
        );
      })}

      {/* …then Your media: what's in no library. */}
      {!empty && !isLoading && (
        <section className="mb-10">
          <div className="mx-3 mb-4 flex items-center gap-3 sm:mx-0">
            <h2 className="text-[20px] font-bold leading-7">Your media</h2>
            <small className="text-sm text-muted-foreground">{mine.media.length}</small>
            <span className="flex-1" />
            <span className="text-xs text-muted-foreground">{mine.hosted ? 'Private unless you change one' : 'Kept on this device'}</span>
          </div>
          {mineSorted.length === 0 ? (
            <div className="mx-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:mx-0">
              Links you add without a library show up here.
            </div>
          ) : (
            <div className="sang-grid">
              {mineSorted.map((m, idx) => {
                const actions = (
                  <>
                    {m.visibility && m.mediaId && (
                      <button
                        type="button"
                        onClick={stop(() => setLevelFor({ kind: 'media', id: m.mediaId! }))}
                        aria-label={`${LEVEL_LABEL[m.visibility]}: who can see ${m.name || 'this'}`}
                        title={`${LEVEL_LABEL[m.visibility]}: change who can see it`}
                        className={iconBtn}
                      >
                        <VisibilityIcon level={m.visibility} />
                      </button>
                    )}
                    {canAdd && (
                      <button
                        type="button"
                        onClick={stop(() => setMoving(m))}
                        aria-label={`Add ${m.name || 'this'} to a library`}
                        title="Add to library…"
                        className={iconBtn}
                      >
                        <ListPlus className="h-4 w-4" />
                      </button>
                    )}
                    {removeBtn(`mine:${m.key}`, `Remove ${m.name || 'this'}`, () => void mine.remove(m).catch((e) => toast.error(errText(e, 'Couldn’t remove it'))))}
                  </>
                );
                return itemCard(m, MINE, actions, m.key || m.mediaId || `${idx}`);
              })}
            </div>
          )}
        </section>
      )}

      {/* …and other people's: public ones, and those opened by link. */}
      {mine.shared.length > 0 && (
        <section id="shared-media" className="mb-10 scroll-mt-20">
          <div className="mx-3 mb-4 flex items-center gap-3 sm:mx-0">
            <h2 className="text-[20px] font-bold leading-7">Shared media</h2>
            <small className="text-sm text-muted-foreground">{mine.shared.length}</small>
            <span className="flex-1" />
            <span className="text-xs text-muted-foreground">From other people here</span>
          </div>
          <div className="sang-grid">
            {foldersFirst(mine.shared).map((m, idx) =>
              itemCard(
                m,
                '@shared',
                m.visibility === 'unlisted' && m.mediaId
                  ? removeBtn(`shared:${m.key}`, `Take ${m.name || 'this'} off my list`, () => libMut.mutate(() => api.forgetShared('media', m.mediaId!)))
                  : null,
                m.key || m.mediaId || `${idx}`,
              ),
            )}
          </div>
        </section>
      )}

      {empty && (
        <div className="mx-3 rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground sm:mx-0">
          <p className="mb-4">Nothing here yet. Add a YouTube link, a Google Drive folder or video, or any video link.</p>
          {canAdd && (
            <Button onClick={() => setAdding(MINE)}>
              <Plus className="h-4 w-4" /> Add link
            </Button>
          )}
        </div>
      )}

      <VisibilitySheet
        open={Boolean(levelOf?.visibility)}
        onClose={() => setLevelFor(null)}
        kind={levelFor?.kind ?? 'library'}
        name={levelOf?.name}
        value={levelOf?.visibility ?? 'private'}
        {...(levelOf?.share ? { link: shareLink(levelOf.share) } : {})}
        onChange={async (visibility) => {
          if (!levelFor) return;
          refresh(levelFor.kind === 'library' ? await api.updateLibrary(levelFor.id, { visibility }) : await api.setMediaVisibility(levelFor.id, visibility));
        }}
      />
      <AddLinkSheet
        open={adding !== null}
        onClose={() => setAdding(null)}
        hosted={mine.hosted}
        libraries={manageable}
        initialTarget={adding ?? MINE}
        onAdd={addLink}
      />
      <AddToLibrarySheet
        item={moving}
        libraries={manageable}
        busy={libMut.isPending}
        onClose={() => setMoving(null)}
        onPick={(to) => moving && moveToLibrary(moving, to)}
      />
      <FolderSheet
        folder={folder}
        onClose={() => setOpenedFolder(null)}
        onPlay={launch}
        savedPct={savedPct}
        posOf={posOf}
        downloadAll={folder ? downloadAllButton(folder.films, folder.name) : null}
      />
      {playSheet}
    </div>
  );
}
