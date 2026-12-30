import { t } from '@sang/words';
import { useNavigate } from '@tanstack/react-router';
import { Info, Share2 } from 'lucide-react';
import { loaded } from '@/app/loaded.ts';
import { useSheets } from '@/shell/sheets.ts';
import { Rooms } from './Rooms.tsx';
import { shareRoom } from './share.ts';
import { useRooms } from './useRooms.ts';

export function RoomsPage() {
  const navigate = useNavigate();
  const sheets = useSheets();
  const of = loaded(useRooms());
  return (
    <Rooms
      of={of.state === 'ready' ? { ...of, data: { rooms: of.data } } : of}
      onNewRoom={sheets.newRoom}
      menuOf={(room) => [
        [
          {
            label: t('Details'),
            icon: Info,
            onSelect: () => void navigate({ to: '/rooms/$id', params: { id: room.id } }),
          },
          { label: t('Share link'), icon: Share2, onSelect: () => void shareRoom(room) },
        ],
      ]}
    />
  );
}
