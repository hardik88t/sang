// A room as a card on Home, or as a row on the Rooms page: tap it to go in, or
// its ⋮ for the room's own page.
import { Link } from '@tanstack/react-router';
import { EllipsisVertical, Lock, Users } from 'lucide-react';
import { tidyTitle, type RoomSummary } from '@sang/core';
import { cn } from '@/lib/utils';
import { Avatar } from './Avatar';
import { useShell } from './ShellContext';
import { Thumb } from './Thumb';
import { CoverThumb } from './library/CoverThumb';
import { ROW_PICTURE, ROW_TITLE } from './library/MediaRow';
import { LEVEL_LABEL, VisibilityIcon } from './Visibility';

export function describeRoom(r: RoomSummary): string {
  if (r.locked && !r.access) return r.people ? `${r.people} ${r.people === 1 ? 'person' : 'people'} inside` : 'Nobody here';
  if (r.watching) return `${r.playing ? 'Watching' : 'Paused on'} ${tidyTitle(r.watching)}`;
  return r.names.length ? r.names.join(', ') : 'Nobody here';
}

/** "Up to 5" for a room with a limit of its own, nothing without one. */
export const sizeLabel = (max?: number | null) => (max ? `Up to ${max}` : '');

/** The room as it is now: in its mini player, this device counts itself before the server's list does. */
function useRoomNow(room: RoomSummary) {
  const { mini } = useShell();
  const here = mini?.roomId === room.id;
  const people = Math.max(room.people || 0, here ? 1 : 0);
  const playing = Boolean(room.playing || (here && mini?.playing));
  const names = room.names.length ? room.names : here && mini?.userName ? [mini.userName] : [];
  const r: RoomSummary = here ? { ...room, people, playing, names, watching: room.watching || mini?.title || null } : room;
  return { r, people, playing, names };
}

export function RoomCard({ room, className }: { room: RoomSummary; className?: string }) {
  const { r, people, playing, names } = useRoomNow(room);
  const size = sizeLabel(r.maxPeople);
  return (
    <div className={cn('sang-card group', className)}>
      <Link to="/r/$roomId" params={{ roomId: r.id }} aria-label={`Open ${r.name}`} className="block">
        <Thumb src={r.thumb} name={r.name} badge={people > 0 ? (playing ? `Live · ${people}` : `${people} here`) : 'Empty'} live={people > 0 && playing} />
      </Link>
      <div className="flex min-w-0 gap-3 px-3 sm:px-0">
        <Link to="/r/$roomId" params={{ roomId: r.id }} tabIndex={-1} className="flex min-w-0 flex-1 gap-3 text-inherit no-underline">
          <Avatar kind="room" name={r.name} size="md" />
          <span className="min-w-0 flex-1">
            <span className="mb-0.5 line-clamp-2 text-[16px] font-medium leading-[22px]">
              {r.name}
              {r.locked && <Lock className="ml-1.5 inline h-3.5 w-3.5 text-muted-foreground" />}
              {r.visibility && (
                <span title={`${LEVEL_LABEL[r.visibility]}${r.by ? ` · by ${r.by}` : ''}`} className="ml-1.5 inline-block text-muted-foreground">
                  <VisibilityIcon level={r.visibility} className="inline h-3.5 w-3.5" />
                  <span className="sr-only">{LEVEL_LABEL[r.visibility]}</span>
                </span>
              )}
              {size && (
                <span title={`${r.maxPeople} people at most`} className="ml-1.5 inline-flex items-center gap-1 rounded bg-[var(--chip)] px-1.5 align-[1px] text-[11px] leading-[18px] text-muted-foreground">
                  <Users className="h-3 w-3" /> {size}
                </span>
              )}
            </span>
            {r.watching && (
              <span className="block truncate text-[14px] leading-5 text-muted-foreground">{names.length ? names.join(', ') : 'Nobody here'}</span>
            )}
            <span className="block truncate text-[14px] leading-5 text-muted-foreground">{describeRoom(r)}</span>
          </span>
        </Link>
        <Link to="/rooms/$roomId" params={{ roomId: r.id }} aria-label={`About ${r.name}`} title="About this room" className="sang-icon-btn -mr-2 -mt-1 shrink-0 text-muted-foreground">
          <EllipsisVertical className="h-5 w-5" />
        </Link>
      </div>
    </div>
  );
}

/** The same room as a row, like a video's in the Library. */
export function RoomRow({ room }: { room: RoomSummary }) {
  const { r, people, playing, names } = useRoomNow(room);
  const live = people > 0 && playing;
  const about = [r.visibility ? LEVEL_LABEL[r.visibility] : '', sizeLabel(r.maxPeople), r.by ? `by ${r.by}` : ''].filter(Boolean).join(' · ');
  return (
    <div className="group flex min-h-[74px] items-center py-[7px] pl-3 pr-0 hover:bg-[var(--hover)] sm:min-h-[94px] sm:rounded-xl sm:pl-2 sm:pr-1">
      <Link to="/r/$roomId" params={{ roomId: r.id }} aria-label={`Open ${r.name}`} className="flex min-w-0 flex-1 items-center gap-3 text-inherit no-underline">
        <CoverThumb
          srcs={r.thumb ? [r.thumb] : []}
          name={r.name}
          icon="room"
          small
          className={ROW_PICTURE}
          overlay={people > 0 ? (
            <span className={`absolute bottom-1 right-1 rounded px-1 text-[11px] font-medium leading-[17px] text-white ${live ? 'bg-[var(--live)]' : 'bg-black/80'}`}>
              {live ? `Live · ${people}` : `${people} here`}
            </span>
          ) : undefined}
        />
        <span className="min-w-0 flex-1">
          <span className={ROW_TITLE}>{r.name}{r.locked && <Lock className="ml-1.5 inline h-3.5 w-3.5 text-muted-foreground" />}</span>
          <span className="mt-0.5 block truncate text-xs leading-[17px] text-muted-foreground">{r.watching && names.length ? `${names.join(', ')} · ` : ''}{describeRoom(r)}</span>
          {about && (
            <span className="flex items-center gap-1 text-xs leading-[17px] text-muted-foreground">
              {r.visibility && <VisibilityIcon level={r.visibility} className="h-3 w-3 shrink-0" />} <span className="truncate">{about}</span>
            </span>
          )}
        </span>
      </Link>
      <Link to="/rooms/$roomId" params={{ roomId: r.id }} aria-label={`About ${r.name}`} title="About this room" className="sang-icon-btn shrink-0 text-muted-foreground">
        <EllipsisVertical className="h-5 w-5" />
      </Link>
    </div>
  );
}
