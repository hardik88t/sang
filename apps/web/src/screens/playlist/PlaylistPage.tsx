import { type PartialWhy, type PlaylistDetails, routes, type VideoCard } from '@sang/protocol';
import { heard, type Phrase, t } from '@sang/words';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import type * as z from 'zod/mini';
import { api, sentence } from '@/app/api.ts';
import { orNone, shown } from '@/app/loaded.ts';
import { queryClient } from '@/app/queries.ts';
import { shareLink } from '@/app/share.ts';
import { canKeep } from '@/features/downloads/device.ts';
import { downloadPicked, listDownload } from '@/features/downloads/many.ts';
import { change } from '@/features/library/doIt.ts';
import { filmMenu, playlistMenu } from '@/features/library/menus.ts';
import { moveVideo } from '@/features/library/move.ts';
import { libraryAt, sharedAt, watchAt } from '@/features/library/places.ts';
import { playlistQuery, refresh } from '@/features/library/queries.ts';
import { useAround } from '@/features/library/useAround.ts';
import { useFilmViews } from '@/features/library/useFilmViews.ts';
import { useVideos, type Videos } from '@/features/library/useVideos.ts';
import { FOLLOWS, playlistView } from '@/features/library/view.ts';
import { count, type FilmView, type Loaded, type Many, say } from '@/ui';
import { Playlist, type PlaylistData } from './Playlist.tsx';

const { playlists } = routes;
/** Why some of what a playlist follows is missing. */
const PARTLY: Record<z.infer<typeof PartialWhy>, Phrase> = {
  nokey: 'These are the newest ones: YouTube shows no more without a key. Whoever runs this Sang can add one.',
  off: 'These are the newest ones: the YouTube Data API isn’t turned on for this Sang’s key.',
  blocked: 'These are the newest ones: this Sang’s Google key isn’t allowed to ask YouTube.',
  limit: 'These are the newest ones: Sang asked YouTube too much today. The rest come tomorrow.',
  refused: 'These are the newest ones: YouTube didn’t give the rest.',
  long: 'These are the first ones: it holds more than a playlist can.',
};

const NONE: readonly VideoCard[] = [];

export function PlaylistPage() {
  const { id } = useParams({ from: '/inside/framed/playlist/$id' });
  const around = useAround();
  const { go, sheets } = around;
  const { queryKey } = playlistQuery(id);
  const details = orNone(useQuery(playlistQuery(id)));
  const videos = useVideos({ in: id as Parameters<typeof useVideos>[0]['in'] });
  const list = details.state === 'ready' ? details.data : null;
  const cards = videos.state === 'ready' ? videos.data.videos : NONE;
  const views = useFilmViews(cards, around.here, id);
  const manages = Boolean(list) && list?.role !== 'guest';

  const look = useMutation({
    mutationFn: () => api(playlists.refresh, { id }),
    onSuccess: (now) => {
      const more = now.videos - (list?.videos ?? now.videos);
      queryClient.setQueryData(queryKey, now);
      refresh();
      if (now.source?.problem) say(heard(now.source.problem), { bad: true });
      else say(more > 0 ? count(more, 'new video') : t('Nothing new'));
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });
  const newLink = useMutation({
    mutationFn: () => api(playlists.newLink, { id }),
    onSuccess: ({ share }) => {
      queryClient.setQueryData(queryKey, (was) => was && { ...was, share });
      void shareLink(list?.name ?? t('A playlist'), sharedAt(share), t('New link copied. The old one no longer works'));
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });
  const leave = () => {
    refresh();
    go(libraryAt({}), { replace: true });
  };

  const play = (how: 'all' | 'shuffle') => {
    const some = cards.filter((video) => !video.hidden && !video.closed);
    // From the first they haven't seen, or from the top when they have seen them all.
    const first = some.find((video) => !video.watched) ?? some[0];
    const any = some[Math.floor(Math.random() * some.length)];
    const start = how === 'all' ? first : any;
    if (start) go(watchAt(start.key, { list: id, shuffle: how === 'shuffle' }));
  };
  const onMany = (what: Many, ids: readonly string[]) => {
    if (what === 'watched') void change((it) => it.markWatched(ids, true));
    else if (what === 'download')
      downloadPicked(
        cards.filter(({ key }) => ids.includes(key)),
        around.here,
      );
    else if (what === 'remove') list && void change((it) => it.takeOut(list, ids));
    else sheets.open({ is: 'save', saving: { title: count(ids.length, 'video'), keys: ids } });
  };
  return (
    <Playlist
      key={id}
      of={together(details, videos, views, look.isPending)}
      menu={
        list
          ? playlistMenu(list, around, {
              onNewLink: () => newLink.mutate(),
              onForget: () => void change(async (it) => (await it.takeOffPlaylist(list)) && leave()),
              onDeleted: leave,
            })
          : []
      }
      menuOf={filmMenu(cards, { ...around, ...(manages && list ? { playlist: list } : {}) })}
      onPlay={play}
      onAdd={() => list && sheets.open({ is: 'add', to: { id, name: list.name } })}
      onRefresh={() => look.mutate()}
      {...(list?.role === 'owner' ? { onLevel: () => sheets.open({ is: 'playlistLevel', list }) } : {})}
      download={list ? listDownload(list, cards, around.here) : null}
      onMove={(from, to) => moveVideo(id, from, to)}
      onMany={onMany}
      downloads={canKeep()}
    />
  );
}

/** The playlist and its videos come in two answers, and the page waits for both. */
function together(
  details: Loaded<PlaylistDetails | null>,
  videos: Loaded<Videos>,
  films: readonly FilmView[],
  checking: boolean,
): Loaded<PlaylistData | null> {
  if (details.state !== 'ready' || !details.data) return details as Loaded<null>;
  const list = details.data;
  const { follows, source } = list;
  const note = source?.problem ? heard(source.problem) : source?.partial && t(PARTLY[source.partial]);
  return shown(videos, ({ videos: _, total: __, ...rest }) => ({
    ...playlistView(list),
    ...rest,
    films,
    mine: list.role !== 'guest',
    level: list.visibility,
    length: list.length,
    ...(list.by ? { by: list.by } : {}),
    ...(follows ? { follows: { what: t(FOLLOWS[follows]), checking, ...(note ? { note } : {}) } } : {}),
  }));
}
