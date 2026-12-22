// The Library: every video you have (media items), and playlists of them, the
// way YouTube sets it out. Taking a video out of a playlist, or deleting the
// playlist, leaves it in the Library; removing it from the Library takes it
// out everywhere.
// On the hosted Sang it's kept with your account. The PC's Sang has no
// accounts: playlists there are the PC's, and each device keeps its own list
// of single videos.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LibrariesResponse, LibrarySource, LibrarySummary, MovieItem, Visibility } from '@sang/core';
import { api } from './api';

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

export const isFolder = (s: LibrarySource) => s.type === 'drive' || s.type === 'folder';

/** The same video or folder, wherever it's listed. */
export const refOf = (s: LibrarySource) => `${s.type}:${s.id}`;

export const itemsOf = (l: LibrarySummary): LibrarySource[] => l.items || (Array.isArray(l.sources) ? l.sources : []);

/** The key a room plays an item by. null for folders. */
export function playKey(s: LibrarySource): string | null {
  if (!s.id) return null;
  return s.type === 'youtube' ? `yt:${s.id}` : s.type === 'driveFile' ? `drive:${s.id}` : s.type === 'link' ? `url:${s.id}` : null;
}

/** A video known only by its key (from Continue watching, a folder or a room) as an item. null for the PC's files. */
export function itemFromKey(key: string, name?: string): LibrarySource | null {
  const [, site, id] = /^(yt|drive|url):(.+)$/s.exec(key) || [];
  if (!site || !id) return null;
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

export function useLibrary() {
  const qc = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me(), staleTime: 30_000 });
  const hosted = Boolean(me?.hosted);
  const { data, isLoading } = useQuery({ queryKey: ['libraries'], queryFn: () => api.libraries(), staleTime: 30_000 });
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
    const add = items.filter((s) => !isFolder(s) && !have.has(refOf(s)));
    if (add.length) writeLocal([...add, ...list]);
  }, [hosted]);

  const inPlaylist = useCallback((l: LibrarySummary, s: LibrarySource) => itemsOf(l).find((x) => refOf(x) === refOf(s)), []);

  /** Add a pasted link to the Library. */
  const add = useCallback(async (link: string, title?: string) => {
    if (hosted) return refresh(await api.addMedia({ link, ...(title ? { title } : {}) }));
    const { item } = await api.resolveMedia({ link, ...(title ? { title } : {}) });
    if (readLocal().some((x) => refOf(x) === refOf(item))) throw new Error('You already have that');
    keepLocal([item]);
  }, [hosted, refresh, keepLocal]);

  /** Out of the Library, every playlist of yours and Continue watching. */
  const remove = useCallback(async (s: LibrarySource) => {
    const key = playKey(s);
    if (hosted) {
      if (!s.mediaId) return;
      refresh(await api.removeMedia(s.mediaId));
    } else {
      for (const l of playlists) {
        const it = l.mine && inPlaylist(l, s);
        if (it) await api.updateLibrary(l.id, { remove: it.key || '' });
      }
      writeLocal(readLocal().filter((x) => refOf(x) !== refOf(s)));
      if (key) await api.forgetProgress(key);
      refresh();
    }
    if (key) api.notWatching(key);
  }, [hosted, playlists, inPlaylist, refresh]);

  const saveTo = useCallback(async (l: LibrarySummary, s: LibrarySource) => {
    const add = hosted && s.mediaId && s.owned !== false && videos.some((v) => v.mediaId === s.mediaId)
      ? { media: s.mediaId }
      : { link: s.url || s.id || '', ...(s.name ? { title: s.name } : {}) };
    keepLocal([s]);
    refresh(await api.updateLibrary(l.id, { add }));
  }, [hosted, videos, keepLocal, refresh]);

  const takeOut = useCallback(async (l: LibrarySummary, s: LibrarySource) => {
    const it = inPlaylist(l, s);
    if (!it) return;
    keepLocal([it]);
    refresh(await api.updateLibrary(l.id, { remove: (hosted && it.mediaId) || it.key || '' }));
  }, [hosted, inPlaylist, keepLocal, refresh]);

  /** A new playlist holding these, in this order. */
  const create = useCallback(async (name: string, items: LibrarySource[] = [], visibility?: Visibility): Promise<string> => {
    const before = new Set(playlists.map((l) => l.id));
    const own = new Set(videos.map((v) => v.mediaId));
    const ids = items.flatMap((s) => (hosted && s.mediaId && own.has(s.mediaId) ? [s.mediaId] : []));
    const byLink = items.filter((s) => !(hosted && s.mediaId && own.has(s.mediaId)));
    keepLocal(items);
    let next = await api.createLibrary({ name, ...(ids.length ? { media: ids } : {}), ...(hosted && visibility ? { visibility } : {}) });
    const id = next.libraries.find((l) => !before.has(l.id))?.id;
    if (!id) throw new Error('That didn’t work');
    try {
      for (const s of byLink) next = await api.updateLibrary(id, { add: { link: s.url || s.id || '', ...(s.name ? { title: s.name } : {}) } });
    } finally {
      refresh(next);
    }
    return id;
  }, [hosted, playlists, videos, keepLocal, refresh]);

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
    hosted, data, isLoading, canManage: Boolean(data?.canManage), playlists, videos, shared, movies,
    add, remove, saveTo, takeOut, create, deletePlaylist, inPlaylist, refresh,
  };
}

export type LibraryActions = ReturnType<typeof useLibrary>;
