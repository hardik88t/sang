import type { RoomDetails, RouteInput, routes } from '@sang/protocol';
import { t } from '@sang/words';
import { Confirm } from '@/ui';
import { LevelSheet, RenameSheet } from '../library/Sheets.tsx';
import { PeopleSheet } from './PeopleSheet.tsx';
import { type PlaylistOption, PlaylistsSheet } from './PlaylistsSheet.tsx';
import { shareRoom } from './share.ts';

type Rooms = typeof routes.rooms;
export type RoomSheet = 'name' | 'level' | 'added' | 'blocked' | 'playlists' | 'delete';
export type RoomChange = Omit<RouteInput<Rooms['change']>, 'id'>;
export type PersonChange = { how: 'addPerson' | 'removePerson' | 'block' | 'unblock'; name: string };

/** Everything that opens over a room's details. */
export function RoomSheets({
  open,
  which,
  onClose,
  room,
  lists,
  busy,
  error,
  onChange,
  onPerson,
  onDelete,
}: {
  open: boolean;
  which: RoomSheet | null;
  onClose: () => void;
  room: RoomDetails;
  /** Their own playlists, once known. */
  lists: readonly PlaylistOption[] | undefined;
  busy: boolean;
  error: string | null;
  onChange: (what: RoomChange, then?: () => void) => void;
  onPerson: (what: PersonChange, then?: () => void) => void;
  onDelete: () => void;
}) {
  const is = (one: RoomSheet) => open && which === one;
  return (
    <>
      <RenameSheet
        key={room.name}
        open={is('name')}
        onClose={onClose}
        title={t('Rename this room')}
        name={room.name}
        note={t('Its link stays the same.')}
        max={40}
        busy={busy}
        error={error}
        onSave={(name) => onChange({ name }, onClose)}
      />
      <LevelSheet
        open={is('level')}
        onClose={onClose}
        of="room"
        level={room.visibility}
        link={`${location.origin}/r/${room.id}`}
        note={
          room.people.length > 1 && room.visibility !== 'private'
            ? t('Making it private sends out anyone inside who isn’t added.')
            : undefined
        }
        onLevel={(visibility) => onChange({ visibility })}
        onCopy={() => void shareRoom(room)}
      />
      <PlaylistsSheet
        open={is('playlists') && Boolean(lists)}
        onClose={onClose}
        onDone={onClose}
        playlists={lists ?? []}
        shared={room.playlists ?? []}
        onShared={(ids) => onChange({ playlists: ids.length ? ids : null })}
      />
      <PeopleSheet
        open={is('added')}
        onClose={onClose}
        which="added"
        names={room.added}
        busy={busy}
        error={error}
        onAdd={(name, then) => onPerson({ how: 'addPerson', name }, then)}
        onRemove={(name) => onPerson({ how: 'removePerson', name })}
      />
      <PeopleSheet
        open={is('blocked')}
        onClose={onClose}
        which="blocked"
        names={room.blocked}
        busy={busy}
        error={error}
        onAdd={(name, then) => onPerson({ how: 'block', name }, then)}
        onRemove={(name) => onPerson({ how: 'unblock', name })}
      />
      <Confirm
        open={is('delete')}
        title={t('Delete {name}?', { name: room.name })}
        verb={t('Delete room')}
        onClose={onClose}
        onConfirm={() => {
          onClose();
          onDelete();
        }}
      >
        {room.people.length
          ? t('Its chat and queue go with it, and everyone in it is sent out. This can’t be undone.')
          : t('Its chat and queue go with it. This can’t be undone.')}
      </Confirm>
    </>
  );
}
