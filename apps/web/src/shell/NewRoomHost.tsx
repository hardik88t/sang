import { routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { api, sentence } from '@/app/api.ts';
import { useGo } from '@/app/go.ts';
import { queryClient, roomsQuery } from '@/app/queries.ts';
import { roomWith } from '@/features/library/places.ts';
import { playlistsQuery } from '@/features/library/queries.ts';
import { NewRoom, type NewRoomProps } from '@/screens/rooms/NewRoom.tsx';
import type { IntoRoom } from './sheets.ts';

/** Makes the room and goes straight into it. */
export function NewRoomHost({
  bring,
  open,
  onClose,
}: {
  /** What it opens with. */
  bring?: IntoRoom | undefined;
  open: boolean;
  onClose: () => void;
}) {
  const { me } = useRouteContext({ from: '/inside' });
  const go = useGo();
  const { data } = useQuery({ ...playlistsQuery, enabled: open });
  const { data: had } = useQuery({ ...roomsQuery, enabled: open, refetchInterval: false });
  const create = useMutation({
    mutationFn: ({ name, level, people, playlists }: Parameters<NewRoomProps['onCreate']>[0]) =>
      api(routes.rooms.create, {
        name,
        visibility: level,
        maxPeople: people,
        // Made to see one film together: it goes when that's over, unless someone keeps it on its page.
        kept: !bring,
        ...(playlists.length ? { playlists } : {}),
      }),
    onSuccess: (room) => {
      void queryClient.invalidateQueries({ queryKey: roomsQuery.queryKey });
      onClose();
      go(bring ? roomWith(room.id, bring.what) : `/r/${room.id}`);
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
      playlists={data?.playlists ?? []}
      taken={had?.rooms.map((room) => room.name) ?? []}
      {...(bring ? { film: bring.title } : {})}
      busy={create.isPending}
      error={create.error ? sentence(create.error) : null}
      onCreate={(room) => create.mutate(room)}
    />
  );
}
