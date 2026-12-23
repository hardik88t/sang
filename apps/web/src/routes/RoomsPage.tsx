// Every room you can see, busiest first.
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { PAGE, PageHead } from '@/components/PageHead';
import { RoomRow } from '@/components/RoomCard';
import { useShell } from '@/components/ShellContext';
import { Button } from '@/components/ui/button';

export function RoomsPage() {
  const { setNewRoomOpen } = useShell();
  const { data: rooms = [], isLoading, error } = useQuery({ queryKey: ['rooms'], queryFn: () => api.rooms(), refetchInterval: 10_000 });
  const sorted = [...rooms].sort((a, b) => (b.people || 0) - (a.people || 0));
  return (
    <div className={PAGE}>
      <PageHead title="Rooms">
        {sorted.length > 0 && <Button onClick={() => setNewRoomOpen(true)}><Plus className="h-4 w-4" /> New room</Button>}
      </PageHead>
      {isLoading ? (
        <p className="mx-3 text-sm text-muted-foreground sm:mx-0">Loading…</p>
      ) : sorted.length > 0 ? (
        <div className="grid gap-x-4 xl:grid-cols-2">{sorted.map((r) => <RoomRow key={r.id} room={r} />)}</div>
      ) : (
        <div className="mx-3 py-10 text-center text-muted-foreground">
          <p className="mb-4 text-[15px]">{error ? 'Couldn’t load your rooms. Try again in a moment.' : 'No rooms yet. A room is a link: everyone in it watches the same moment.'}</p>
          {!error && <Button onClick={() => setNewRoomOpen(true)}><Plus className="h-4 w-4" /> Make the first one</Button>}
        </div>
      )}
    </div>
  );
}
