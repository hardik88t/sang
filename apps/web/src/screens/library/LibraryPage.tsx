import type { PlaylistCard, VideoCard } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { loaded, shown } from '@/app/loaded.ts';
import { useSettled } from '@/app/useSettled.ts';
import { canKeep } from '@/features/downloads/device.ts';
import { downloadPicked } from '@/features/downloads/many.ts';
import { change } from '@/features/library/doIt.ts';
import { filmMenu } from '@/features/library/menus.ts';
import { libraryAt } from '@/features/library/places.ts';
import { inLibrary, playlistsQuery } from '@/features/library/queries.ts';
import { useAround } from '@/features/library/useAround.ts';
import { useFilmViews } from '@/features/library/useFilmViews.ts';
import { useVideos } from '@/features/library/useVideos.ts';
import { playlistView } from '@/features/library/view.ts';
import { matcher } from '@/screens/search/match.ts';
import { count, type Loaded, type Many } from '@/ui';
import { Library, type LibraryData, type LibraryView } from './Library.tsx';

const NONE: readonly VideoCard[] = [];

export function LibraryPage() {
  const address: LibraryView = useSearch({ from: '/inside/framed/library' });
  const around = useAround();
  const { go, sheets } = around;
  const [q, setQ] = useTyped(address.q, (typed) => go(libraryAt({ ...address, q: typed }), { replace: true }));
  const view = { ...address, q };
  const { tab } = address;

  const lists = loaded(useQuery({ ...playlistsQuery, enabled: tab === 'playlists' || tab === 'shared' }));
  const videos = useVideos(inLibrary(address), tab !== 'playlists');
  const cards = videos.state === 'ready' && tab !== 'playlists' ? videos.data.videos : NONE;
  const views = useFilmViews(cards, around.here);
  const films = (): Loaded<LibraryData> =>
    shown(videos, ({ videos: _, ...rest }) => ({ ...rest, playlists: [], films: views }));
  const playlists = shown(lists, ({ playlists: all }) => pick(all, view).map(playlistView));
  const of: Loaded<LibraryData> =
    tab === 'playlists'
      ? shown(playlists, (some) => ({ playlists: some, films: [], total: 0 }))
      : tab === 'shared' && playlists.state !== 'ready'
        ? playlists
        : shown(films(), (data) => ({ ...data, playlists: playlists.state === 'ready' ? playlists.data : [] }));

  const onMany = (what: Many, ids: readonly string[]) => {
    const some = cards.filter((video) => ids.includes(video.key));
    const title = some.length === 1 && some[0] ? some[0].title : count(ids.length, 'video');
    if (what === 'watched') void change((it) => it.markWatched(ids, true));
    else if (what === 'download') downloadPicked(some, around.here);
    else if (what === 'playlist') sheets.open({ is: 'save', saving: { title, keys: ids } });
    else if (tab === 'shared') void change((it) => it.takeOffShared(some));
    else sheets.open({ is: 'removeVideos', from: tab === 'history' ? 'history' : 'library', keys: ids, title });
  };
  return (
    <Library
      view={view}
      hrefFor={(change) => libraryAt({ ...view, ...change })}
      onView={({ q: typed, ...change }) => {
        if (typed !== undefined) setQ(typed);
        if (Object.keys(change).length) go(libraryAt({ ...view, ...change, q: typed ?? q }), { replace: true });
      }}
      of={of}
      menuOf={filmMenu(cards, { ...around, ...(tab === 'history' ? { list: tab } : {}) })}
      onAdd={sheets.add}
      onNewPlaylist={() => sheets.open({ is: 'newPlaylist' })}
      onMany={onMany}
      downloads={canKeep()}
    />
  );
}

/** What's typed shows at once, and is in the address a moment later. Back puts the old words in the box again. */
function useTyped(q: string, write: (q: string) => void) {
  const [typed, setTyped] = useState(q);
  const settled = useSettled(typed);
  const written = useRef(q);
  const latest = useRef(write);
  latest.current = write;
  useEffect(() => {
    if (settled === written.current) return;
    written.current = settled;
    latest.current(settled);
  }, [settled]);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setTyped(q);
  }, [q]);
  return [typed, setTyped] as const;
}

/** Their own on the first tab, everyone else's on the last. */
function pick(all: readonly PlaylistCard[], { tab, q, level, sort }: LibraryView): PlaylistCard[] {
  const hit = matcher(q);
  const own = tab === 'playlists';
  const some = all.filter(
    (list) => list.mine === own && (!own || level === 'any' || list.visibility === level) && hit(list.name, list.by),
  );
  if (sort === 'new') return some;
  const byName = some.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return sort === 'az' ? byName : byName.reverse();
}
