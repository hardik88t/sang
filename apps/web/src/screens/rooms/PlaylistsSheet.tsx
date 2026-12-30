import { t } from '@sang/words';
import { Button, CheckRow, count, Empty, Sheet } from '@/ui';

export interface PlaylistOption {
  id: string;
  name: string;
  videos: number;
}

/** Which of their playlists everyone in a room can play from. */
export function PlaylistsSheet({
  open,
  onClose,
  onBack,
  onDone,
  playlists,
  shared,
  onShared,
}: {
  open: boolean;
  onClose: () => void;
  onBack?: () => void;
  onDone: () => void;
  playlists: readonly PlaylistOption[];
  shared: readonly string[];
  onShared: (ids: string[]) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      {...(onBack ? { onBack } : {})}
      title={t('Playlists to share in it')}
      note={t('People in the room can play from these. Without any, each person sees only their own Library.')}
      actions={
        <Button look="main" onClick={onDone}>
          {t('Done')}
        </Button>
      }
    >
      {playlists.length === 0 && <Empty title={t('No playlists yet')} />}
      <ul className="divide-y divide-line">
        {playlists.map((p) => (
          <li key={p.id}>
            <CheckRow
              label={p.name}
              note={count(p.videos, 'video')}
              on={shared.includes(p.id)}
              onChange={(on) => onShared(on ? [...shared, p.id] : shared.filter((id) => id !== p.id))}
            />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
