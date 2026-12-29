import type { VideoCard } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { loaded, shown } from '@/app/loaded.ts';
import { filmMenu } from '@/features/library/menus.ts';
import { homeQuery } from '@/features/library/queries.ts';
import { useAround } from '@/features/library/useAround.ts';
import { filmView, playlistView } from '@/features/library/view.ts';
import type { FilmView } from '@/ui';
import { useRooms } from '../rooms/useRooms.ts';
import { roomView } from '../rooms/view.ts';
import { Home } from './Home.tsx';

const alone = (videos: readonly VideoCard[]): FilmView[] => videos.map((video) => filmView(video));

export function HomePage() {
  const { viewer } = useRouteContext({ from: '/inside' });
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
              rooms: rooms.data.map((room) => roomView(room, viewer.username)),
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
      onJoinByLink={sheets.search}
    />
  );
}
