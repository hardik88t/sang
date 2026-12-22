// "Your media": links you added that aren't in any library. Only you see them,
// unless you make one unlisted or public.
// On the hosted Sang they're kept with your account; the PC's Sang has no
// accounts, so there each device keeps its own list.
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LibrarySource, MovieItem } from '@sang/core';
import { api } from './api';

const LOCAL_KEY = 'sang-my-media';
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
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 200))); } catch { /* quota */ }
  for (const fn of listeners) fn();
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

export function useMyMedia() {
  const qc = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me(), staleTime: 30_000 });
  const hosted = Boolean(me?.hosted);
  const { data: libData } = useQuery({ queryKey: ['libraries'], queryFn: () => api.libraries(), enabled: hosted, staleTime: 30_000 });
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

  const media = hosted ? libData?.media || [] : local;
  const shared = hosted ? libData?.shared || [] : [];   // other people's

  const add = useCallback(async (link: string, title?: string) => {
    if (hosted) {
      const next = await api.addMedia({ link, ...(title ? { title } : {}) });
      qc.setQueryData(['libraries'], next);
      void qc.invalidateQueries({ queryKey: ['movies'] });
      return;
    }
    const { item } = await api.resolveMedia({ link, ...(title ? { title } : {}) });
    const list = readLocal();
    if (list.some((x) => x.key === item.key)) throw new Error('You already have that');
    writeLocal([item, ...list]);
  }, [hosted, qc]);

  const remove = useCallback(async (m: LibrarySource) => {
    if (hosted && m.mediaId) {
      const next = await api.removeMedia(m.mediaId);
      qc.setQueryData(['libraries'], next);
      void qc.invalidateQueries({ queryKey: ['movies'] });
      return;
    }
    writeLocal(readLocal().filter((x) => x.key !== m.key));
  }, [hosted, qc]);

  // The films for Home: the hosted server already lists them (lib "@mine").
  const movies = hosted ? [] : local.map((m) => mediaAsMovie(m)).filter((x): x is MovieItem => Boolean(x));

  return { hosted, media, shared, add, remove, movies };
}
