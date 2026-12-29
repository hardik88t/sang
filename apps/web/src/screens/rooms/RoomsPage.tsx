import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { Info, Share2 } from 'lucide-react';
import { loaded } from '@/app/loaded.ts';
import { useSheets } from '@/shell/sheets.ts';
import { Rooms } from './Rooms.tsx';
import { shareRoom } from './share.ts';
import { useRooms } from './useRooms.ts';
import { roomView } from './view.ts';

export function RoomsPage() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const sheets = useSheets();
  const of = loaded(useRooms());
  return (
    <Rooms
      of={of.state === 'ready' ? { ...of, data: { rooms: of.data.map((r) => roomView(r, viewer.username)) } } : of}
      onNewRoom={sheets.newRoom}
      menuOf={(room) => [
        [
          {
            label: 'Details',
            icon: Info,
            onSelect: () => void navigate({ to: '/rooms/$id', params: { id: room.id } }),
          },
          { label: 'Share link', icon: Share2, onSelect: () => void shareRoom(room) },
        ],
      ]}
    />
  );
}
