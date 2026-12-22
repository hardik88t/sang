// A room as a card, on Home and the Rooms page: tap it to go in, or its ⓘ
// for the room's own page.
import { Link } from '@tanstack/react-router';
import { Info, Lock, Users } from 'lucide-react';
import { tidyTitle, type RoomSummary } from '@sang/core';
import { cn } from '@/lib/utils';
import { Avatar } from './Avatar';
import { useShell } from './ShellContext';
import { Thumb } from './Thumb';
import { LEVEL_LABEL, VisibilityIcon } from './Visibility';

export function describeRoom(r: RoomSummary): string {
  if (r.locked && !r.access) return r.people ? `${r.people} ${r.people === 1 ? 'person' : 'people'} inside` : 'Nobody here';
  if (r.watching) return `${r.playing ? 'Watching' : 'Paused on'} ${tidyTitle(r.watching)}`;
  return r.names.length ? r.names.join(', ') : 'Nobody here';
}

/** "Couple" for a room of two, "Up to 5" for another limit, nothing without one. */
export const sizeLabel = (max?: number | null) => (max === 2 ? 'Couple' : max ? `Up to ${max}` : '');

export function RoomCard({ room, className }: { room: RoomSummary; className?: string }) {
  const { mini } = useShell();
  // In its mini player, this device counts itself before the server's list does.
  const here = mini?.roomId === room.id;
  const people = Math.max(room.people || 0, here ? 1 : 0);
  const playing = Boolean(room.playing || (here && mini?.playing));
  const names = room.names.length ? room.names : here && mini?.userName ? [mini.userName] : [];
  const r: RoomSummary = here ? { ...room, people, playing, names, watching: room.watching || mini?.title || null } : room;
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
        <Link to="/rooms/$roomId" params={{ roomId: r.id }} aria-label={`About ${r.name}`} title="About this room" className="sang-icon-btn -mr-2 -mt-1 shrink-0">
          <Info className="h-5 w-5" />
        </Link>
      </div>
    </div>
  );
}
