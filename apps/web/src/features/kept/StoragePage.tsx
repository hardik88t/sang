import { routes, type Smaller, type StoredFilm, type Ways } from '@sang/protocol';
import { heard, t } from '@sang/words';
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
const ShrinkSheet = later(async () => (await import('./ShrinkSheet.tsx')).ShrinkSheet);

const s = routes.storage;
const PAGE = 100;
/** While something is on its way, and otherwise. */
const [SOON_MS, LATER_MS] = [4_000, 20_000];

type Change =
  | { what: 'keep'; id: string; keep: 'week' | 'month' | 'forever' }
  | { what: 'mine' | 'remove' | 'delete' | 'stopShrink'; id: string }
  | { what: 'shrink'; id: string; to: Smaller; both: boolean }
  | { what: 'clear'; ids: string[] };

/** Does it, and gives back what to say: only what the page doesn't show by itself. */
async function doIt(change: Change): Promise<string | undefined> {
  switch (change.what) {
    case 'keep':
      await api(s.keep, { id: change.id, keep: change.keep });
      return undefined;
    case 'shrink':
      await api(s.shrink, { id: change.id, to: change.to, both: change.both });
      return undefined;
    case 'stopShrink':
      await api(s.stopShrink, { id: change.id });
      return undefined;
    case 'mine':
      await api(s.onlyMine, { id: change.id });
      return t('It’s only in your Library now');
    case 'remove':
      await api(s.remove, { id: change.id });
      return undefined;
    case 'delete':
      await api(s.removeFilm, { id: change.id });
      return undefined;
    case 'clear':
      return t('{size} came back', { size: bytes((await api(s.clear, { ids: change.ids })).bytes) });
  }
}

function toCopy(film: StoredFilm, onStop: (what: 'remove' | 'stopShrink') => void): CopyView {
  const { work, state } = film;
  const shrinks = work?.doing === 'shrink';
  // Deleting half a film isn't what stopping the rest of it means.
  const stop = shrinks ? () => onStop('stopShrink') : state === 'part' ? undefined : () => onStop('remove');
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
    unfinished: shrinks && state === 'coming',
    ...(film.canShrink ? { shrink: 'can' } : shrinks ? { shrink: 'going' } : {}),
    ...(state === 'ready' && film.why ? { trouble: t('Not made smaller. {why}', { why: heard(film.why) }) } : {}),
    ...(work ? { job: jobView(work, stop) } : {}),
    ...(state === 'failed' ? { job: { state, doing: '', why: film.why && heard(film.why) } } : {}),
  };
}

/** /admin/storage */
export function StoragePage() {
  const navigate = useNavigate();
  const [view, setView] = useState<StorageView>({ sort: 'new', by: '', pinned: false });
  const [n, setN] = useState(PAGE);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [shrinking, setShrinking] = useState<{ film: StoredFilm; ways: Ways } | null>(null);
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
      setShrinking(null);
      if (done) say(done);
    },
    onError: (error) => say(sentence(error), { bad: true }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [s.look.path] }),
  });
  const cleaning = useMutation({
    mutationFn: () => api(s.clearing, {}),
    onSuccess: (clearing) => {
      if (clearing.groups.length) setAsking({ what: 'clear', clearing });
      else say(t('There’s nothing to clean up'));
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });

  const finding = useMutation({
    mutationFn: async (film: StoredFilm) => ({ film, ways: await api(s.ways, { id: film.id }) }),
    onSuccess: setShrinking,
    onError: (error) => say(sentence(error), { bad: true }),
  });

  const byId = (id: string) => query.data?.films.find((one) => one.id === id);
  const about = (what: 'mine' | 'delete') => (id: string) => {
    const film = byId(id);
    if (film) setAsking({ what, copy: toCopy(film, () => {}) });
  };
  const more = { more: () => setN((now) => now + PAGE), loadingMore: query.isPlaceholderData };

  return (
    <>
      <Storage
        now={Date.now()}
        of={shown(loaded(query), (d) => ({
          copies: d.films.map((film) => toCopy(film, (what) => change.mutate({ what, id: film.id }))),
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
          const key = byId(id)?.film?.key;
          if (key) void navigate({ to: '/watch/$key', params: { key } });
        }}
        onKeep={(id, keep) => change.mutate({ what: 'keep', id, keep })}
        onOnlyMine={about('mine')}
        onRemove={(id) => change.mutate({ what: 'remove', id })}
        onShrink={(id) => {
          const film = byId(id);
          if (film) finding.mutate(film);
        }}
        onStopShrink={(id) => change.mutate({ what: 'stopShrink', id })}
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
      {shrinking && (
        <ShrinkSheet
          copy={toCopy(shrinking.film, () => {})}
          ways={shrinking.ways}
          busy={change.isPending}
          onShrink={(to, both) => change.mutate({ what: 'shrink', id: shrinking.film.id, to, both })}
          onClose={() => setShrinking(null)}
        />
      )}
    </>
  );
}
