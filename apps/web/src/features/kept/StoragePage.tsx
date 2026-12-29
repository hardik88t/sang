import { routes, type StoredFilm } from '@sang/protocol';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, ask, sentence } from '@/app/api.ts';
import { loaded, shown } from '@/app/loaded.ts';
import { queryClient } from '@/app/queries.ts';
import { type CopyView, Storage, type StorageView } from '@/screens/admin/Storage.tsx';
import { bytes, later, say } from '@/ui';
import type { Asking } from './AskFirst.tsx';
import { jobView } from './kept.ts';

// The page comes first; this is fetched when something is asked.
const AskFirst = later(async () => (await import('./AskFirst.tsx')).AskFirst);

const s = routes.storage;
const PAGE = 100;
/** While something is on its way, and otherwise. */
const [SOON_MS, LATER_MS] = [4_000, 20_000];

type Change =
  | { what: 'keep'; id: string; keep: 'week' | 'month' | 'forever' }
  | { what: 'mine' | 'remove' | 'delete'; id: string }
  | { what: 'clear'; ids: string[] };

/** Does it, and gives back what to say: only what the page doesn't show by itself. */
async function doIt(change: Change): Promise<string | undefined> {
  switch (change.what) {
    case 'keep':
      await api(s.keep, { id: change.id, keep: change.keep });
      return undefined;
    case 'mine':
      await api(s.onlyMine, { id: change.id });
      return 'It’s only in your Library now';
    case 'remove':
      await api(s.remove, { id: change.id });
      return undefined;
    case 'delete':
      await api(s.removeFilm, { id: change.id });
      return undefined;
    case 'clear':
      return `${bytes((await api(s.clear, { ids: change.ids })).bytes)} came back`;
  }
}

function toCopy(film: StoredFilm, onStop: () => void): CopyView {
  const { work, state } = film;
  return {
    id: film.id,
    title: film.film?.title ?? '',
    poster: film.film?.thumb ?? null,
    length: film.film?.length ?? null,
    bytes: film.bytes,
    addedAt: film.addedAt,
    goesAt: film.goesAt,
    keep: film.keep,
    by: film.by,
    libraries: film.libraries,
    playing: film.lately,
    hidden: film.film === null,
    half: state === 'part',
    ...(film.film?.zip ? { zip: film.film.zip } : {}),
    ...(work ? { job: jobView(work, onStop) } : {}),
    ...(state === 'failed' ? { job: { state, doing: '', why: film.why } } : {}),
  };
}

/** /admin/storage. Owner: the storage thread. */
export function StoragePage() {
  const navigate = useNavigate();
  const [view, setView] = useState<StorageView>({ sort: 'new', by: '', pinned: false });
  const [n, setN] = useState(PAGE);
  const [asking, setAsking] = useState<Asking | null>(null);
  const { sort, by, pinned } = view;
  const query = useQuery({
    // What the server does by itself is left out: vite/firstLoad.ts asks for just the address.
    ...ask(s.look, {
      ...(sort === 'new' ? {} : { sort }),
      ...(by ? { by } : {}),
      ...(pinned ? { pinned: 'yes' } : {}),
      ...(n > PAGE ? { n } : {}),
    }),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.films.some((film) => film.work) ? SOON_MS : LATER_MS),
  });

  const change = useMutation({
    mutationFn: doIt,
    onSuccess: (done) => {
      setAsking(null);
      if (done) say(done);
    },
    onError: (error) => say(sentence(error), { bad: true }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [s.look.path] }),
  });
  const cleaning = useMutation({
    mutationFn: () => api(s.clearing, {}),
    onSuccess: (clearing) => {
      if (clearing.groups.length) setAsking({ what: 'clear', clearing });
      else say('There’s nothing to clean up');
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });

  const stop = (id: string) => change.mutate({ what: 'remove', id });
  const films = query.data?.films ?? [];
  const about = (what: 'mine' | 'delete') => (id: string) => {
    const film = films.find((one) => one.id === id);
    if (film) setAsking({ what, copy: toCopy(film, () => {}) });
  };
  const more = { more: () => setN((now) => now + PAGE), loadingMore: query.isPlaceholderData };

  return (
    <>
      <Storage
        now={Date.now()}
        of={shown(loaded(query), (d) => ({
          copies: d.films.map((film) => toCopy(film, () => stop(film.id))),
          total: d.total,
          used: d.used,
          limit: d.limit,
          sounds: d.sounds,
          converting: d.converting,
          people: d.people,
          ...(d.more ? more : {}),
        }))}
        view={view}
        onView={(to) => {
          setView((now) => ({ ...now, ...to }));
          setN(PAGE);
        }}
        onPlay={(id) => {
          const key = films.find((one) => one.id === id)?.film?.key;
          if (key) void navigate({ to: '/watch/$key', params: { key } });
        }}
        onKeep={(id, keep) => change.mutate({ what: 'keep', id, keep })}
        onOnlyMine={about('mine')}
        onRemove={stop}
        onDelete={about('delete')}
        onCleanUp={() => cleaning.mutate()}
        cleaning={cleaning.isPending}
      />
      {asking && (
        <AskFirst
          asking={asking}
          busy={change.isPending}
          onConfirm={() =>
            change.mutate(
              asking.what === 'clear'
                ? { what: 'clear', ids: asking.clearing.ids }
                : { what: asking.what, id: asking.copy.id },
            )
          }
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}
