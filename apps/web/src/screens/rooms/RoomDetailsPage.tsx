import { routes } from '@sang/protocol';
import { t } from '@sang/words';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useRouteContext } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ApiError, api, ask, sentence } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import { queryClient, roomsQuery } from '@/app/queries.ts';
import { playlistsQuery } from '@/features/library/queries.ts';
import { later, say, whenQuiet } from '@/ui';
import { NotFound } from '../NotFound.tsx';
import { RoomDetails } from './RoomDetails.tsx';
import type { PersonChange, RoomChange, RoomSheet } from './RoomSheets.tsx';
import { shareRoom } from './share.ts';
import { useInside } from './useRooms.ts';
import { known } from './view.ts';

const r = routes.rooms;
// Fetched once the page is quiet: nobody waits for them to see the room.
const code = () => import('./RoomSheets.tsx');
const RoomSheets = later(async () => (await code()).RoomSheets);

export function RoomDetailsPage() {
  const { id } = useParams({ from: '/inside/framed/rooms/$id' });
  const { viewer } = useRouteContext({ from: '/inside' });
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<RoomSheet | null>(null);
  const lists = useQuery({ ...playlistsQuery, enabled: sheet === 'playlists' }).data?.playlists;
  const query = ask(r.get, { id });
  const inside = useInside();
  const room = useQuery({ ...query, refetchInterval: 15_000, select: (data) => known(data, inside) });
  const again = () => queryClient.invalidateQueries({ queryKey: roomsQuery.queryKey });
  const change = useMutation({
    mutationFn: (what: RoomChange) => api(r.change, { id, ...what }),
    // The switch moves at once, and goes back if the server says no.
    onMutate: async ({ rules, ...rest }: RoomChange) => {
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
    mutationFn: ({ how, name }: PersonChange) => api(r[how], { id, name }),
    onSuccess: (now) => {
      queryClient.setQueryData(query.queryKey, (was) => was && { ...was, ...now });
      void again();
    },
    onError: (error) => {
      if (sheet !== 'added' && sheet !== 'blocked') say(sentence(error), { bad: true });
    },
  });
  const show = (which: RoomSheet) => {
    // What went wrong before isn't about this one.
    person.reset();
    change.reset();
    setSheet(which);
  };
  useEffect(() => whenQuiet(() => code().catch(() => {})), []); // Asked for again when one is opened.
  if (room.error instanceof ApiError && room.error.code === 'gone') return <NotFound />;
  const data = room.data;
  const failed = change.error ?? person.error;
  return (
    <>
      <RoomDetails
        of={loaded(room)}
        me={viewer.username}
        onShare={() => (data?.visibility === 'private' ? show('level') : data && void shareRoom(data))}
        onRename={() => show('name')}
        onLevel={() => show('level')}
        onPeople={show}
        {...(room.data?.role === 'owner' ? { onPlaylists: () => show('playlists') } : {})}
        onKeep={(kept) => change.mutate({ kept })}
        onRules={(rules) => change.mutate({ rules })}
        onMost={(maxPeople) => change.mutate({ maxPeople })}
        onBlock={(name) =>
          person.mutate({ how: 'block', name }, { onSuccess: () => say(t('Blocked {name}', { name })) })
        }
        onDelete={() => show('delete')}
      />
      {data && (
        <RoomSheets
          open={sheet !== null}
          which={sheet}
          onClose={() => setSheet(null)}
          room={data}
          lists={lists}
          busy={change.isPending || person.isPending}
          error={failed ? sentence(failed) : null}
          onChange={(what, then) => change.mutate(what, { onSuccess: then })}
          onPerson={(what, then) => person.mutate(what, { onSuccess: then })}
          onDelete={() => remove.mutate()}
        />
      )}
    </>
  );
}
