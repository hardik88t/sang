import { type RoomCard, routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { api, ask } from '../app/api.ts';
import { queryClient } from '../app/queries.ts';

// Owner: the design thread. For now it is enough to make a room and go in.
export function HomePage() {
  const navigate = useNavigate();
  const rooms = useQuery({ ...ask(routes.rooms.list, {}), refetchInterval: 15_000 });
  const create = useMutation({
    mutationFn: (name: string) => api(routes.rooms.create, { name }),
    onSuccess: async (room) => {
      await queryClient.invalidateQueries({ queryKey: [routes.rooms.list.path] });
      await navigate({ to: '/r/$id', params: { id: room.id } });
    },
  });
  return (
    <main className="grid gap-4 py-4">
      <h1 className="font-semibold text-2xl">Rooms</h1>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(String(new FormData(event.currentTarget).get('name') ?? ''));
        }}
      >
        <input
          aria-label="Name of the room"
          className="min-h-11 grow rounded-lg border border-line bg-raised px-3"
          name="name"
          placeholder="Film night"
          required
        />
        <button
          className="min-h-11 cursor-pointer rounded-lg bg-accent px-4 text-on-accent"
          disabled={create.isPending}
          type="submit"
        >
          New room
        </button>
      </form>
      {create.error && <p role="alert">{create.error.message}</p>}
      {rooms.error && <p role="alert">{rooms.error.message}</p>}
      <ul className="grid gap-2">
        {rooms.data?.rooms.map((room) => (
          <Row key={room.id} room={room} />
        ))}
      </ul>
      {rooms.data?.rooms.length === 0 && (
        <p className="text-soft">No rooms yet. Make one and send its link to someone.</p>
      )}
    </main>
  );
}

function Row({ room }: { room: RoomCard }) {
  return (
    <li>
      <Link className="block rounded-lg border border-line p-3" params={{ id: room.id }} to="/r/$id">
        <b>{room.name}</b>
        <span className="block text-soft text-sm">
          {room.people.length ? `${room.people.join(', ')} in it now` : 'Nobody in it now'}
        </span>
      </Link>
    </li>
  );
}
