// Every room you can see, busiest first.
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { RoomCard } from '@/components/RoomCard';
import { useShell } from '@/components/ShellContext';
import { CardSkeletonGrid } from '@/components/Thumb';
import { Button } from '@/components/ui/button';

export function RoomsPage() {
  const { setNewRoomOpen } = useShell();
  const { data: rooms = [], isLoading, error } = useQuery({ queryKey: ['rooms'], queryFn: () => api.rooms(), refetchInterval: 10_000 });
  const sorted = [...rooms].sort((a, b) => (b.people || 0) - (a.people || 0));
  return (
    <div className="px-0 pb-8 pt-3 sm:px-3 md:px-6 md:pt-5">
      <div className="mx-3 mb-4 flex items-center gap-3 sm:mx-0">
        <h1 className="flex-1 text-[24px] font-bold leading-tight">Rooms</h1>
        {sorted.length > 0 && (
          <button type="button" onClick={() => setNewRoomOpen(true)} className="sang-chip-btn"><Plus className="h-4 w-4" /> <span>New room</span></button>
        )}
      </div>
      {isLoading ? (
        <CardSkeletonGrid />
      ) : sorted.length > 0 ? (
        <div className="sang-grid">{sorted.map((r) => <RoomCard key={r.id} room={r} />)}</div>
      ) : (
        <div className="mx-3 py-10 text-center text-muted-foreground">
          <p className="mb-4 text-[15px]">{error ? 'Couldn’t load your rooms. Try again in a moment.' : 'No rooms yet. A room is a link: everyone in it watches the same moment.'}</p>
          {!error && <Button onClick={() => setNewRoomOpen(true)}><Plus className="h-4 w-4" /> Make the first one</Button>}
        </div>
      )}
    </div>
  );
}
