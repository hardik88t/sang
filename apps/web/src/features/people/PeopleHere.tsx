import type { RoomClient } from '@sang/room-client';
import { Smartphone } from 'lucide-react';
import { useStore } from '@/app/useStore.ts';
import { Face } from '@/ui';
import { here } from './here.ts';

const NOBODY: ReadonlySet<string> = new Set();

/** Who is in the room, for the panel beside the film or a sheet. */
export function PeopleHere({
  room,
  loading = NOBODY,
}: {
  room: RoomClient;
  /** The devices the film is waiting for, by id. */
  loading?: ReadonlySet<string>;
}) {
  const people = here(useStore(room.people), useStore(room.me), loading);
  return (
    <ul aria-label="Watching" className="grid">
      {people.map((p) => (
        <li key={p.account} className="flex min-h-12 items-center gap-3 py-1.5">
          <Face name={p.name} size={32} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-label">
              <b className="truncate font-semibold">{p.name}</b>
              {p.you && <span className="text-muted">(you)</span>}
              {p.devices > 1 && <Smartphone size={14} className="shrink-0 text-muted" aria-label="On two devices" />}
            </span>
            {(p.away || p.loading) && (
              <span className="block text-small text-warn">{p.away ? 'Connection lost' : 'Buffering…'}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
