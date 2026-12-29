import { routes } from '@sang/protocol';
import { useMutation } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { api, sentence } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import { NewRoom, type NewRoomProps } from '@/screens/rooms/NewRoom.tsx';
import { roomsQuery } from '@/screens/rooms/useRooms.ts';

/** Makes the room and goes straight into it. */
export function NewRoomHost({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { me } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: ({ name, level, people, playlists }: Parameters<NewRoomProps['onCreate']>[0]) =>
      api(routes.rooms.create, {
        name,
        visibility: level,
        maxPeople: people,
        ...(playlists.length ? { playlists } : {}),
      }),
    onSuccess: async (room) => {
      void queryClient.invalidateQueries({ queryKey: roomsQuery.queryKey });
      onClose();
      await navigate({ to: '/r/$id', params: { id: room.id } });
    },
  });
  return (
    <NewRoom
      open={open}
      onClose={() => {
        create.reset();
        onClose();
      }}
      mostPeople={me.site.maxPeople}
      playlists={[]}
      busy={create.isPending}
      error={create.error ? sentence(create.error) : null}
      onCreate={(room) => create.mutate(room)}
    />
  );
}
