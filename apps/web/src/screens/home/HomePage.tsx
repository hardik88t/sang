import { useRouteContext } from '@tanstack/react-router';
import { loaded } from '@/app/loaded.ts';
import { useSheets } from '@/shell/sheets.ts';
import { useRooms } from '../rooms/useRooms.ts';
import { roomView } from '../rooms/view.ts';
import { Home } from './Home.tsx';

// The library thread's films join the rooms here once their routes are in.
export function HomePage() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const sheets = useSheets();
  const of = loaded(useRooms());
  return (
    <Home
      of={
        of.state === 'ready'
          ? {
              ...of,
              data: { rooms: of.data.map((r) => roomView(r, viewer.username)), going: [], playlists: [], shared: [] },
            }
          : of
      }
      downloads={[]}
      menuOf={() => []}
      onNewRoom={sheets.newRoom}
      onAdd={sheets.add}
      onJoinByLink={sheets.search}
    />
  );
}
