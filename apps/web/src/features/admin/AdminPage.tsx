import { type Account, type AdminRoom, type RouteInput, type RouteOutput, routes } from '@sang/protocol';
import { t } from '@sang/words';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useDeferredValue, useRef, useState } from 'react';
import { type ApiError, api, ask, sentence } from '@/app/api.ts';
import { loaded } from '@/app/loaded.ts';
import { meQuery, queryClient } from '@/app/queries.ts';
import { Admin, type AdminData, type PersonDo } from '@/screens/admin/Admin.tsx';
import { bytes, type Loaded, later, say } from '@/ui';
import type { MadeLink } from './sheets.tsx';

// The list comes first; these are fetched when one is opened.
const sheets = () => import('./sheets.tsx');
const LinkSheet = later(async () => (await sheets()).LinkSheet);
const NewPersonSheet = later(async () => (await sheets()).NewPersonSheet);
const DeletePerson = later(async () => (await sheets()).DeletePerson);
const CloseRoom = later(async () => (await sheets()).CloseRoom);

const a = routes.admin;
const settingsQuery = ask(a.settings, {});
const again = (route: { path: string }) => queryClient.invalidateQueries({ queryKey: [route.path] });
const complain = (error: unknown) => say(sentence(error), { bad: true });

/** Does something to someone, and gives back what to say about it. */
async function doTo({ id, username }: Account, what: Exclude<PersonDo, 'link'>): Promise<string> {
  const who = { id: String(id) };
  switch (what) {
    case 'trust':
      await api(a.changePerson, { ...who, trusted: true });
      return t('{username} is trusted', { username });
    case 'untrust':
      await api(a.changePerson, { ...who, trusted: false });
      return t('{username} isn’t trusted any more', { username });
    case 'admin':
      await api(a.changePerson, { ...who, role: 'admin' });
      return t('{username} is an admin', { username });
    case 'unadmin':
      await api(a.changePerson, { ...who, role: 'user' });
      return t('{username} isn’t an admin any more', { username });
    case 'signOut':
      await api(a.signOutPerson, who);
      return t('{username} is signed out everywhere', { username });
    case 'delete':
      await api(a.removePerson, who);
      return t('The account of {username} is deleted', { username });
  }
}

type Asking = { what: 'delete'; person: Account } | { what: 'close'; room: AdminRoom };

/** /admin */
export function AdminPage() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const [q, setQ] = useState('');
  const [making, setMaking] = useState(false);
  const [link, setLink] = useState<MadeLink | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const of = useAdminData(useDeferredValue(q.trim()));

  const person = useMutation({
    mutationFn: ({ who, what }: { who: Account; what: Exclude<PersonDo, 'link'> }) => doTo(who, what),
    onSuccess: (done) => {
      setAsking(null);
      say(done);
    },
    onError: complain,
    onSettled: () => Promise.all([again(a.people), again(a.rooms)]),
  });
  const makeLink = useMutation({
    mutationFn: async (who: Account | null): Promise<MadeLink> =>
      who ? { ...(await api(a.signInLink, { id: String(who.id) })), whose: who.username } : await api(a.invite, {}),
    onSuccess: (made) => {
      setLink(made);
      void again(a.invites);
    },
    onError: complain,
  });
  const endInvite = useMutation({
    mutationFn: (id: string) => api(a.endInvite, { id }),
    onError: complain,
    onSettled: () => again(a.invites),
  });
  const add = useMutation<unknown, ApiError, RouteInput<typeof a.addPerson>>({
    mutationFn: (who) => api(a.addPerson, who),
    onSuccess: (_made, { username }) => {
      setMaking(false);
      say(t('{username} has an account now', { username }));
      void again(a.people);
    },
  });
  const close = useMutation({
    mutationFn: (room: AdminRoom) => api(a.closeRoom, { id: room.id }),
    onSuccess: () => setAsking(null),
    onError: complain,
    onSettled: () => again(a.rooms),
  });
  const settings = useChangeSettings();

  return (
    <>
      <Admin
        of={of}
        me={viewer.username}
        now={Date.now()}
        q={q}
        onQ={setQ}
        onInvite={() => makeLink.mutate(null)}
        onEndInvite={(id) => endInvite.mutate(id)}
        onNewPerson={() => setMaking(true)}
        onPerson={(who, what) => {
          if (what === 'link') makeLink.mutate(who);
          else if (what === 'delete') setAsking({ what, person: who });
          else person.mutate({ who, what });
        }}
        onCloseRoom={(room) => setAsking({ what: 'close', room })}
        onSettings={(change) => settings.mutate(change)}
      />
      {link && <LinkSheet link={link} onClose={() => setLink(null)} />}
      {making && (
        <NewPersonSheet
          busy={add.isPending}
          error={add.error}
          onMake={(username, password) => add.mutate({ username, password })}
          onClose={() => {
            setMaking(false);
            add.reset();
          }}
        />
      )}
      {asking?.what === 'delete' && (
        <DeletePerson
          person={asking.person}
          busy={person.isPending}
          onConfirm={() => person.mutate({ who: asking.person, what: 'delete' })}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.what === 'close' && (
        <CloseRoom
          room={asking.room}
          busy={close.isPending}
          onConfirm={() => close.mutate(asking.room)}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

/** Everything the page shows, once all of it is there. */
function useAdminData(q: string): Loaded<AdminData> {
  const people = useInfiniteQuery({
    queryKey: [a.people.path, q],
    queryFn: ({ pageParam, signal }) =>
      api(a.people, { ...(q ? { q } : {}), ...(pageParam === null ? {} : { after: pageParam }) }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    placeholderData: keepPreviousData,
  });
  const invites = useQuery(ask(a.invites, {}));
  const settings = useQuery(settingsQuery);
  const rooms = useQuery({ ...ask(a.rooms, {}), refetchInterval: 15_000 });
  // What the server says of the key changes on its own, or once somebody has done what the page says.
  const sources = useQuery({
    ...ask(a.sources, {}),
    refetchInterval: ({ state }) => (state.data?.drive === 'trying' ? 2_000 : 60_000),
  });
  // Only how full it is. Without an answer that's left out.
  const { data: films } = useQuery(ask(routes.storage.look, { n: 1 }));
  const [p, i, s, r] = [loaded(people), loaded(invites), loaded(settings), loaded(rooms)];
  if (p.state !== 'ready') return p;
  if (i.state !== 'ready') return i;
  if (s.state !== 'ready') return s;
  if (r.state !== 'ready') return r;
  return {
    state: 'ready',
    data: {
      people: p.data.pages.flatMap((page) => page.people),
      peopleTotal: p.data.pages[0]?.total ?? 0,
      ...(people.hasNextPage ? { morePeople: () => void people.fetchNextPage() } : {}),
      loadingMore: people.isFetchingNextPage,
      invites: i.data.invites,
      rooms: r.data.rooms,
      settings: s.data,
      sources: loaded(sources),
      ...(films ? { storage: t('{used} of {limit}', { used: bytes(films.used), limit: bytes(films.limit) }) } : {}),
    },
  };
}

/**
 * The switch moves at once, and goes back if the server says no. One change at a time, so that the last tap has the last
 * word, and what the server says of an earlier one moves nothing any more.
 */
function useChangeSettings() {
  const { queryKey } = settingsQuery;
  /** As the server has them. */
  const saved = useRef<RouteOutput<typeof a.settings> | undefined>(undefined);
  const mutationKey = ['settings'];
  const isLast = () => queryClient.isMutating({ mutationKey }) === 1;
  return useMutation({
    mutationKey,
    scope: { id: 'settings' },
    mutationFn: (change: RouteInput<typeof a.changeSettings>) => api(a.changeSettings, change),
    onMutate: async (change) => {
      if (isLast()) saved.current = queryClient.getQueryData(queryKey);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, (now) => now && { ...now, ...change });
    },
    onSuccess: (now) => {
      saved.current = now;
      if (isLast()) queryClient.setQueryData(queryKey, now);
      void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    },
    onError: (error) => {
      if (isLast()) queryClient.setQueryData(queryKey, saved.current);
      complain(error);
    },
  });
}
