import { type RouteInput, routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useRouteContext } from '@tanstack/react-router';
import { useState } from 'react';
import { ApiError, api, ask, sentence } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import { queryClient, roomsQuery } from '@/app/queries.ts';
import { playlistsQuery } from '@/features/library/queries.ts';
import { say } from '@/ui';
import { LevelSheet, RenameSheet } from '../library/Sheets.tsx';
import { NotFound } from '../NotFound.tsx';
import { PeopleSheet } from './PeopleSheet.tsx';
import { PlaylistsSheet } from './PlaylistsSheet.tsx';
import { RoomDetails } from './RoomDetails.tsx';
import { shareRoom } from './share.ts';
import { useInside } from './useRooms.ts';
import { known } from './view.ts';

const r = routes.rooms;
type Change = Omit<RouteInput<typeof r.change>, 'id'>;

export function RoomDetailsPage() {
  const { id } = useParams({ from: '/inside/framed/rooms/$id' });
  const { viewer } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<'name' | 'level' | 'added' | 'blocked' | 'playlists' | null>(null);
  const lists = useQuery({ ...playlistsQuery, enabled: sheet === 'playlists' }).data?.playlists;
  const query = ask(r.get, { id });
  const inside = useInside();
  const room = useQuery({ ...query, refetchInterval: 15_000, select: (data) => known(data, inside) });
  const again = () => queryClient.invalidateQueries({ queryKey: roomsQuery.queryKey });
  const change = useMutation({
    mutationFn: (what: Change) => api(r.change, { id, ...what }),
    // The switch moves at once, and goes back if the server says no.
    onMutate: async ({ rules, ...rest }: Change) => {
      await queryClient.cancelQueries({ queryKey: query.queryKey });
      const before = queryClient.getQueryData(query.queryKey);
      const kept = Object.fromEntries(Object.entries(rules ?? {}).filter(([, value]) => value !== null));
      queryClient.setQueryData(query.queryKey, (now) => now && { ...now, ...rest, rules: { ...now.rules, ...kept } });
      return before;
    },
    onSuccess: (now) => {
      queryClient.setQueryData(query.queryKey, now);
      void again();
    },
    onError: (error, _what, before) => {
      if (before) queryClient.setQueryData(query.queryKey, before);
      if (sheet !== 'name') say(sentence(error), { bad: true });
    },
  });
  const remove = useMutation({
    mutationFn: () => api(r.remove, { id }),
    onSuccess: async () => {
      await again();
      await navigate({ to: '/rooms', replace: true });
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });
  const person = useMutation({
    mutationFn: ({ how, name }: { how: 'addPerson' | 'removePerson' | 'block' | 'unblock'; name: string }) =>
      api(r[how], { id, name }),
    onSuccess: (now) => {
      queryClient.setQueryData(query.queryKey, (was) => was && { ...was, ...now });
      void again();
    },
  });
  const close = () => {
    setSheet(null);
    person.reset();
    change.reset();
  };
  if (room.error instanceof ApiError && room.error.code === 'gone') return <NotFound />;
  const data = room.data;
  const added = sheet === 'added';
  return (
    <>
      <RoomDetails
        of={loaded(room)}
        me={viewer.username}
        onShare={() => (data?.visibility === 'private' ? setSheet('level') : data && void shareRoom(data))}
        onRename={() => setSheet('name')}
        onLevel={() => setSheet('level')}
        onPeople={setSheet}
        {...(room.data?.role === 'owner' ? { onPlaylists: () => setSheet('playlists') } : {})}
        onKeep={(kept) => change.mutate({ kept })}
        onRules={(rules) => change.mutate({ rules })}
        onMost={(maxPeople) => change.mutate({ maxPeople })}
        onBlock={(name) => person.mutate({ how: 'block', name }, { onSuccess: () => say(`Blocked ${name}`) })}
        onDelete={() => remove.mutate()}
      />
      {data && (
        <>
          <RenameSheet
            key={data.name}
            open={sheet === 'name'}
            onClose={close}
            title="Rename this room"
            name={data.name}
            note="Its link stays the same."
            max={40}
            busy={change.isPending}
            error={change.error ? sentence(change.error) : null}
            onSave={(name) => change.mutate({ name }, { onSuccess: close })}
          />
          <LevelSheet
            open={sheet === 'level'}
            onClose={close}
            of="room"
            level={data.visibility}
            link={`${location.origin}/r/${data.id}`}
            note={
              data.people.length > 1 && data.visibility !== 'private'
                ? 'Making it private sends out anyone inside who isn’t added.'
                : undefined
            }
            onLevel={(visibility) => change.mutate({ visibility })}
            onCopy={() => void shareRoom(data)}
          />
          <PlaylistsSheet
            open={sheet === 'playlists' && Boolean(lists)}
            onClose={close}
            onDone={close}
            playlists={lists ?? []}
            shared={data.playlists ?? []}
            onShared={(ids) => change.mutate({ playlists: ids.length ? ids : null })}
          />
          <PeopleSheet
            open={added || sheet === 'blocked'}
            onClose={close}
            which={added ? 'added' : 'blocked'}
            names={added ? data.added : data.blocked}
            busy={person.isPending}
            error={person.error ? sentence(person.error) : null}
            onAdd={(name) => person.mutate({ how: added ? 'addPerson' : 'block', name })}
            onRemove={(name) => person.mutate({ how: added ? 'removePerson' : 'unblock', name })}
          />
        </>
      )}
    </>
  );
}
