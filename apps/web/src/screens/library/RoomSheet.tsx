import { t } from '@sang/words';
import { Plus } from 'lucide-react';
import { Button, Empty, RoomRow, type RoomView, Sheet } from '@/ui';

/** Which room it goes on in. Their `href` takes it along. */
export function RoomSheet({
  open,
  onClose,
  what,
  rooms,
  onNew,
}: {
  open: boolean;
  onClose: () => void;
  what: string;
  /** Busiest first. */
  rooms: readonly RoomView[];
  onNew: () => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Watch in a room')}
      note={what}
      actions={
        <Button look="main" icon={Plus} onClick={onNew}>
          {t('New room')}
        </Button>
      }
    >
      {rooms.length ? (
        <ul>
          {rooms.map((room) => (
            <RoomRow key={room.id} room={room} />
          ))}
        </ul>
      ) : (
        <Empty title={t('No rooms yet')}>{t('Make one, then send its link to whoever should come.')}</Empty>
      )}
    </Sheet>
  );
}
