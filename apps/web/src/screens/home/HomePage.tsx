import type { VideoCard } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { loaded, shown } from '@/app/loaded.ts';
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
const alone = (videos: readonly VideoCard[]): FilmView[] => videos.map((video) => filmView(video));

export function HomePage() {
  const { me } = useRouteContext({ from: '/inside' });
  const { bringing } = me.account ?? {};
  const around = useAround();
  const { sheets } = around;
  const rooms = loaded(useRooms());
  const films = loaded(useQuery(homeQuery));
  const known = films.state === 'ready' ? films.data : { going: [], playlists: [], shared: [] };
  const going = filmMenu(known.going, { ...around, list: 'going' });
  const others = filmMenu([...known.playlists.flatMap((one) => one.videos), ...known.shared], around);
  return (
    <Home
      of={
        rooms.state === 'ready'
          ? shown(films, (data) => ({
              rooms: rooms.data,
              going: alone(data.going),
              playlists: data.playlists.map(({ list, videos }) => ({
                ...playlistView(list),
                films: videos.map((video) => filmView(video, { list: list.id })),
              })),
              shared: alone(data.shared),
            }))
          : rooms
      }
      downloads={[]}
      // The same video can be on two shelves: in the first one it can be taken off.
      menuOf={(film) => {
        const menu = going(film);
        return menu.length ? menu : others(film);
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
