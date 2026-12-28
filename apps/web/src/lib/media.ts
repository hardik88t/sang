// The Library: every video you have (media items), and playlists of them, the
// way YouTube sets it out. A playlist is your own list of videos, or an imported
// one that shows what a Drive folder, a YouTube playlist or a PC folder holds
// (`sourceOf`) and changes only there. Taking a video out of a playlist, or deleting the
// playlist, leaves it in the Library; removing it from the Library takes it
// out everywhere.
// On the hosted Sang it's kept with your account. The PC's Sang has no
// accounts: playlists there are the PC's, and each device keeps its own list
// of single videos.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { encodeVideoKey, type LibrariesResponse, type LibrarySource, type LibrarySummary, type MovieItem, type Visibility } from '@sang/core';
import { api, type PlaylistEntry } from './api';
import { isMaking } from './copies';
import { linkKind } from '@/components/library/linkKind';

const LOCAL_KEY = 'sang-my-media';
const LOCAL_MAX = 1000;
const listeners = new Set<() => void>();

function readLocal(): LibrarySource[] {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.key === 'string') : [];
  } catch {
    return [];
  }
}

function writeLocal(list: LibrarySource[]) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, LOCAL_MAX))); } catch { /* quota */ }
  for (const fn of listeners) fn();
}

/** Holds videos rather than being one: a Drive folder, a YouTube playlist, a zip or a PC folder. */
export const isFolder = (s: LibrarySource) => s.type === 'drive' || s.type === 'ytPlaylist' || s.type === 'zip' || s.type === 'folder';

/** The same video or folder, wherever it's listed. */
export const refOf = (s: LibrarySource) => `${s.type}:${s.id}`;

export const itemsOf = (l: LibrarySummary): LibrarySource[] => l.items || (Array.isArray(l.sources) ? l.sources : []);

/** What an imported playlist follows; null for someone's own list. */
export function sourceOf(l: LibrarySummary): LibrarySource | null {
  const items = itemsOf(l);
  return items.length === 1 && isFolder(items[0]!) ? items[0]! : null;
}

/** The key a room plays an item by. null for folders. */
export function playKey(s: LibrarySource): string | null {
  if (!s.id) return null;
  return s.type === 'youtube' ? `yt:${s.id}` : s.type === 'driveFile' ? `drive:${s.id}` : s.type === 'link' ? `url:${s.id}` : s.type === 'film' ? s.id : null;
}

/** The route param for /video/$id for a video item; null for folders or non-addressable items. */
export function videoRouteId(
  item: LibrarySource,
  ctx?: { hosted?: boolean; videos?: LibrarySource[]; shared?: LibrarySource[] },
): string | null {
  if (isFolder(item)) return null;
  if (ctx?.hosted) {
    if (item.mediaId) return item.mediaId;
    const ref = refOf(item);
    const match = ctx.videos?.find((v) => refOf(v) === ref && v.mediaId)
      || ctx.shared?.find((v) => refOf(v) === ref && v.mediaId);
    if (match?.mediaId) return match.mediaId;
  }
  const key = playKey(item);
  return key ? encodeVideoKey(key) : null;
}

/** A video known only by its key (from Continue watching, a folder or a room) as an item. null for what only a room can play. */
export function itemFromKey(key: string, name?: string): LibrarySource | null {
  const [, site, id] = /^(yt|drive|url):(.+)$/s.exec(key) || [];
  if (!key || /^(link|p2p):/.test(key)) return null;
  if (!site || !id) return { key: `film:${key}`, type: 'film', id: key, name: name || key.split('/').pop()!.replace(/\.[a-z0-9]{2,4}$/i, ''), thumb: `/thumb/${encodeURIComponent(key)}` };
  const base = { key, id, name: name || 'Video' };
  if (site === 'yt') return { ...base, type: 'youtube', url: `https://www.youtube.com/watch?v=${id}`, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
  if (site === 'drive') return { ...base, type: 'driveFile', url: `https://drive.google.com/file/d/${id}/view`, thumb: `https://drive.google.com/thumbnail?id=${id}&sz=w480` };
  return { ...base, type: 'link', url: id };
}

// A media item as a film a page can play: same shape the servers send.
export function mediaAsMovie(m: LibrarySource, lib = '@mine'): MovieItem | null {
  const name = m.name || 'Video';
  const where = { lib, rel: name, item: m.key };
  if (m.type === 'youtube' && m.id) return { path: `yt:${m.id}`, name, yt: true, playable: true, thumb: `https://i.ytimg.com/vi/${m.id}/mqdefault.jpg`, in: [where] };
  if (m.type === 'driveFile' && m.id) return { path: `drive:${m.id}`, name, drive: true, playable: true, thumb: `https://drive.google.com/thumbnail?id=${m.id}&sz=w480`, in: [where] };
  if (m.type === 'film' && m.id) return { path: m.id, name, playable: true, thumb: m.thumb ?? null, in: [where] };
  if (m.type === 'link' && m.id) return { path: `url:${m.id}`, name, link: m.id, playable: true, thumb: null, in: [where] };
  return null;
}

/** This device's own list first, then what only the PC's playlists hold. */
export function mergeLocal(local: LibrarySource[], playlists: LibrarySummary[]): LibrarySource[] {
  const have = new Set(local.map(refOf));
  const out = [...local];
  for (const l of playlists) {
    for (const s of itemsOf(l)) {
      if (isFolder(s) || have.has(refOf(s))) continue;
      have.add(refOf(s));
      out.push(s);
    }
  }
  return out;
}

/** One video for the server to put in a playlist. What's shown here was checked before, so its name goes along. */
const entryFor = (s: LibrarySource, own: (id?: string) => boolean): PlaylistEntry =>
  s.type === 'film' ? { film: s.id || '', ...(s.name ? { title: s.name } : {}) }
    : own(s.mediaId) ? { media: s.mediaId! }
      : { link: s.url || s.id || '', ...(s.name ? { title: s.name } : {}) };

export function useLibrary() {
  const qc = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me(), staleTime: 30_000 });
  const hosted = Boolean(me?.hosted);
  const { data, isLoading } = useQuery({ queryKey: ['libraries'], queryFn: () => api.libraries(), staleTime: 30_000,
    // While a film is being copied, to show how far it is.
    refetchInterval: (q) => (q.state.data?.media?.some((m) => isMaking(m.copy)) ? 5000 : false) });
  const [local, setLocal] = useState<LibrarySource[]>(() => readLocal());

  useEffect(() => {
    const sync = () => setLocal(readLocal());
    listeners.add(sync);
    window.addEventListener('storage', sync);
    return () => {
      listeners.delete(sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const playlists = useMemo(() => data?.libraries || [], [data]);
  const videos = useMemo(() => (hosted ? data?.media || [] : mergeLocal(local, playlists)), [hosted, data, local, playlists]);
  const shared = hosted ? data?.shared || [] : [];   // other people's
  const own = useMemo(() => playlists.filter((l) => l.mine && !sourceOf(l)), [playlists]);   // the ones a video can be saved to
  const isOwn = useCallback((id?: string) => Boolean(hosted && id && videos.some((v) => v.mediaId === id)), [hosted, videos]);

  const refresh = useCallback((next?: LibrariesResponse) => {
    if (next) qc.setQueryData(['libraries'], next);
    else void qc.invalidateQueries({ queryKey: ['libraries'] });
    void qc.invalidateQueries({ queryKey: ['movies'] });
  }, [qc]);

  // On the PC's Sang, a single video stays on this device's list when it leaves a playlist.
  const keepLocal = useCallback((items: LibrarySource[]) => {
    if (hosted) return;
    const list = readLocal();
    const have = new Set(list.map(refOf));
    const add = items.filter((s) => !isFolder(s) && s.type !== 'film' && !have.has(refOf(s)));
    if (add.length) writeLocal([...add, ...list]);
  }, [hosted]);

  const inPlaylist = useCallback((l: LibrarySummary, s: LibrarySource) => itemsOf(l).find((x) => refOf(x) === refOf(s)), []);

  const renameOnPC = useCallback(async (s: LibrarySource, name: string) => {
    for (const l of playlists) {
      const it = l.mine && inPlaylist(l, s);
      if (it) await api.updateLibrary(l.id, { rename: { media: it.key || '', title: name } });
    }
    writeLocal(readLocal().map((x) => (refOf(x) === refOf(s) ? { ...x, name } : x)));
    refresh();
  }, [playlists, inPlaylist, refresh]);

  /** Add a pasted link to the Library. A Drive folder or a YouTube playlist becomes a playlist: `made` is its id. A video that's there already takes the name given (`renamed`). */
  const add = useCallback(async (link: string, title?: string): Promise<{ made?: string; renamed?: boolean }> => {
    const named = { link, ...(title ? { title } : {}) };
    const kind = linkKind(link);
    if (hosted || kind === 'drive_folder' || kind === 'youtube_playlist' || kind === 'zip') {
      const next = hosted ? await api.addMedia(named) : await api.createLibrary({ ...(title ? { name: title } : {}), add: { link } });
      refresh(next);
      return { made: next.made, renamed: next.renamed };
    }
    const { item } = await api.resolveMedia(named);
    if (videos.some((x) => refOf(x) === refOf(item))) {
      if (!title) throw new Error('You already have that');
      await renameOnPC(item, title);
      return { renamed: true };
    }
    keepLocal([item]);
    return {};
  }, [hosted, refresh, keepLocal, videos, renameOnPC]);

  /** A video's own name, everywhere it's listed. Empty: the name it came with. */
  const rename = useCallback(async (s: LibrarySource, title: string) => {
    if (hosted) {
      if (s.mediaId) refresh(await api.renameMedia(s.mediaId, title));
      return;
    }
    await renameOnPC(s, title || (await api.resolveMedia({ link: s.url || s.id || '' })).item.name || 'Video');
  }, [hosted, refresh, renameOnPC]);

  /** Out of the Library, every playlist of yours and Continue watching. */
  const remove = useCallback(async (items: LibrarySource | LibrarySource[]) => {
    const list = Array.isArray(items) ? items : [items];
    const keys = list.flatMap((s) => playKey(s) || []);
    if (hosted) {
      const ids = list.flatMap((s) => s.mediaId || []);
      if (!ids.length) return;
      refresh(ids.length === 1 ? await api.removeMedia(ids[0]!) : await api.removeMediaList(ids));
    } else {
      const refs = new Set(list.map(refOf));
      for (const l of playlists) {
        const there = l.mine && !sourceOf(l) ? itemsOf(l).filter((x) => refs.has(refOf(x))) : [];
        if (there.length) await api.updateLibrary(l.id, { remove: there.map((x) => x.key || '') });
      }
      writeLocal(readLocal().filter((x) => !refs.has(refOf(x))));
      for (const key of keys) await api.forgetProgress(key);
      refresh();
    }
    for (const key of keys) api.notWatching(key);
  }, [hosted, playlists, refresh]);

  /** Marked as watched, or as not, for whoever is asking. */
  const markWatched = useCallback(async (items: LibrarySource[], watched: boolean) => {
    await api.markWatched(items.flatMap((s) => { const movie = playKey(s); return movie ? [{ movie, title: s.name || '' }] : []; }), watched);
    await qc.invalidateQueries({ queryKey: ['movies'] });
  }, [qc]);

  /** Videos into a playlist of yours, after what's there; those it has already are skipped. */
  const saveTo = useCallback(async (l: LibrarySummary, items: LibrarySource | LibrarySource[]) => {
    const list = Array.isArray(items) ? items : [items];
    const next = await api.updateLibrary(l.id, { videos: list.map((s) => entryFor(s, isOwn)) });
    keepLocal(list);
    refresh(next);
    return { added: next.added ?? list.length, left: next.left ?? 0 };
  }, [isOwn, keepLocal, refresh]);

  /** Everything in one playlist into another of yours. */
  const copyTo = useCallback(async (from: LibrarySummary, to: LibrarySummary) => {
    const next = await api.updateLibrary(to.id, { add: { playlist: from.id } });
    refresh(next);
    return { added: next.added ?? 0, left: next.left ?? 0 };
  }, [refresh]);

  // A video that's there through its folder (in a playlist from before
  // playlists were flat) is hidden; its folder goes on being followed.
  const takeOut = useCallback(async (l: LibrarySummary, items: LibrarySource | LibrarySource[]) => {
    const list = Array.isArray(items) ? items : [items];
    const there = list.flatMap((s) => inPlaylist(l, s) || []);
    const hide = list.flatMap((s) => (inPlaylist(l, s) ? [] : playKey(s) || []));
    if (!there.length && !hide.length) return;
    keepLocal(there);
    refresh(await api.updateLibrary(l.id, {
      ...(there.length ? { remove: there.map((it) => (hosted && it.mediaId) || it.key || '') } : {}),
      ...(hide.length ? { hide } : {}),
    }));
  }, [hosted, inPlaylist, keepLocal, refresh]);

  /** A new playlist holding these videos, in this order: its id. */
  const create = useCallback(async (name: string, items: LibrarySource[] = [], visibility?: Visibility): Promise<string> => {
    const next = await api.createLibrary({ name, videos: items.map((s) => entryFor(s, isOwn)), ...(hosted && visibility ? { visibility } : {}) });
    keepLocal(items);
    refresh(next);
    if (!next.made) throw new Error('That didn’t work');
    return next.made;
  }, [hosted, isOwn, keepLocal, refresh]);

  /** A new playlist of your own with everything in another. */
  const createFrom = useCallback(async (name: string, from: LibrarySummary, visibility?: Visibility) => {
    const next = await api.createLibrary({ name, add: { playlist: from.id }, ...(hosted && visibility ? { visibility } : {}) });
    refresh(next);
    return { added: next.added ?? 0, left: next.left ?? 0 };
  }, [hosted, refresh]);

  const deletePlaylist = useCallback(async (l: LibrarySummary) => {
    keepLocal(itemsOf(l));
    refresh(await api.deleteLibrary(l.id));
  }, [keepLocal, refresh]);

  // The films for Home that are in no playlist: the hosted server lists them itself (lib "@mine").
  const movies = useMemo(() => {
    if (hosted) return [];
    const listed = new Set(playlists.flatMap((l) => itemsOf(l).map(refOf)));
    return local.filter((s) => !listed.has(refOf(s))).map((m) => mediaAsMovie(m)).filter((x): x is MovieItem => Boolean(x));
  }, [hosted, local, playlists]);

  return {
    hosted, copies: Boolean(me?.copies), data, isLoading, canManage: Boolean(data?.canManage), playlists, own, videos, shared, movies,
    add, rename, remove, markWatched, saveTo, copyTo, takeOut, create, createFrom, deletePlaylist, inPlaylist, refresh,
  };
}

export type LibraryActions = ReturnType<typeof useLibrary>;
