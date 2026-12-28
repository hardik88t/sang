// From watching solo to watching with others: pick a room, or make one, and it
// carries on from the same second with the same queue (lib/soloRoom.ts).
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListPlus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { tidyTitle } from '@sang/core';
import { api } from '@/lib/api';
import { carryTo, soloSnapshot } from '@/lib/soloRoom';
import { Avatar } from './Avatar';
import { describeRoom } from './RoomCard';
import { Sheet } from './ui/primitives';

const ROW = 'flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer disabled:opacity-50';

export function WatchTogetherSheet({ open, onClose, onSave, video }: {
  open: boolean;
  onClose: () => void;
  onSave?: () => void;
  video?: { path: string; title: string; pos?: number };
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [making, setMaking] = useState(false);
  const { data: rooms = [] } = useQuery({ queryKey: ['rooms'], queryFn: () => api.rooms(), enabled: open, refetchInterval: 10_000 });

  const go = (roomId: string) => {
    onClose();
    if (video) {
      const t = video.pos && video.pos > 30 ? Math.floor(video.pos) : undefined;
      void navigate({ to: '/r/$roomId', params: { roomId }, search: { play: video.path, ...(t !== undefined ? { t } : {}) } });
      return;
    }
    const at = soloSnapshot();
    if (at) carryTo(roomId, at);
    void navigate({ to: '/r/$roomId', params: { roomId } });
  };
  const make = async () => {
    setMaking(true);
    try {
      const name = tidyTitle(video?.title || soloSnapshot()?.title || '').trim() || 'Watch party';
      const room = await api.createRoom({ name: name.slice(0, 20).trim(), ephemeral: true });
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      go(room.id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMaking(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Watch in a room" subtitle={video ? video.title : 'Carries on from this moment, with the same queue'}>
      <div className="pb-3">
        <button type="button" disabled={making} onClick={() => void make()} className={ROW}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--chip-on)] text-[var(--chip-on-text)]">
            <Plus className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">{making ? 'Making a room…' : 'New room'}</span>
            <span className="block text-xs text-muted-foreground">Then share its link with whoever should join</span>
          </span>
        </button>
        {rooms.filter((r) => !r.locked || r.access).map((r) => (
          <button key={r.id} type="button" onClick={() => go(r.id)} className={ROW}>
            <Avatar kind="room" name={r.name} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{r.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{describeRoom(r)}</span>
            </span>
            {r.people > 0 && <span className="rounded bg-[var(--live)] px-1.5 py-0.5 text-[11px] font-medium text-white">{r.people} live</span>}
          </button>
        ))}
        {onSave && (
          <button type="button" onClick={onSave} className={`${ROW} mt-1 border-t border-border`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center"><ListPlus className="h-5 w-5" /></span>
            <span className="text-[15px] font-medium">Save to playlist</span>
          </button>
        )}
      </div>
    </Sheet>
  );
}
