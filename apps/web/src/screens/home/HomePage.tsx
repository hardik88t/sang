import type { VideoCard } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo } from 'react';
import { loaded, shown } from '@/app/loaded.ts';
import { keeping } from '@/features/downloads/device.ts';
import { deviceMenu } from '@/features/downloads/menu.ts';
import { savedView } from '@/features/downloads/saved.ts';
import { useFilmsHere } from '@/features/downloads/useDevice.ts';
import { filmMenu } from '@/features/library/menus.ts';
import { homeQuery } from '@/features/library/queries.ts';
import { useAround } from '@/features/library/useAround.ts';
import { filmView, playlistView } from '@/features/library/view.ts';
import type { FilmView } from '@/ui';
import { useRooms } from '../rooms/useRooms.ts';
import { Home } from './Home.tsx';

// Home is worth more than this line: without it, it's there the next time Home comes up.
const Arriving = lazy(() =>
  import('@/features/account/Arriving.tsx').then(
    (part) => ({ default: part.Arriving }),
    () => ({ default: () => null }),
  ),
);

export function HomePage() {
  const { me } = useRouteContext({ from: '/inside' });
  const { bringing } = me.account ?? {};
  const around = useAround();
  const { sheets } = around;
  const rooms = loaded(useRooms());
  const films = loaded(useQuery(homeQuery));
  const saved = useFilmsHere();
  const cutOff = [rooms, films].some((of) => (of.state === 'loading' ? of.tried : of.state !== 'ready'));
  // Then what's on this device is all there is to watch, and it's looked at right away.
  useEffect(() => {
    if (cutOff) void keeping();
  }, [cutOff]);
  // Whole ones: the rest would stop halfway.
  const hereNow = useMemo(
    () =>
      (saved ?? [])
        .filter(({ state }) => state === 'done')
        .sort((a, b) => b.used - a.used)
        .map(savedView),
    [saved],
  );
  const known = films.state === 'ready' ? films.data : { going: [], playlists: [], loose: [], shared: [] };
  const going = filmMenu(known.going, { ...around, list: 'going' });
  const alone = (videos: readonly VideoCard[]): FilmView[] =>
    videos.map((video) => filmView(video, { here: around.here[video.key] }));
  const others = filmMenu([...known.playlists.flatMap((one) => one.videos), ...known.loose, ...known.shared], around);
  return (
    <Home
      of={
        rooms.state === 'ready'
          ? shown(films, (data) => ({
              rooms: rooms.data,
              going: alone(data.going),
              playlists: data.playlists.map(({ list, videos }) => ({
                ...playlistView(list),
                films: videos.map((video) =>
                  filmView(video, { place: { list: list.id }, here: around.here[video.key] }),
                ),
              })),
              loose: alone(data.loose),
              shared: alone(data.shared),
            }))
          : rooms
      }
      downloads={hereNow}
      // The same video can be on two shelves: in the first one it can be taken off.
      menuOf={(film) => {
        const menu = going(film);
        if (menu.length) return menu;
        const here = around.here[film.id];
        const other = others(film);
        return other.length || !here ? other : deviceMenu({ key: film.id, title: film.title }, here);
      }}
      onNewRoom={sheets.newRoom}
      onAdd={sheets.add}
      onJoinByLink={() => sheets.search()}
      notice={
        (bringing === 'waiting' || bringing === 'failed') && (
          <Suspense fallback={null}>
            <Arriving />
          </Suspense>
        )
      }
    />
  );
}
