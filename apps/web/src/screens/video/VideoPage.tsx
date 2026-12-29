import type { VideoDetails } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useGo } from '@/app/go.ts';
import { orNone, shown } from '@/app/loaded.ts';
import { copyOf, keepFilm, keptQuery, letFilmGo } from '@/features/kept/kept.ts';
import { markWatched, takeOffShared, takeOut } from '@/features/library/changes.ts';
import { libraryAt, playlistAt, watchAt } from '@/features/library/places.ts';
import { videoQuery } from '@/features/library/queries.ts';
import { SITE, troubleOf } from '@/features/library/view.ts';
import { useSheets } from '@/shell/sheets.ts';
import { Video, type VideoData } from './Video.tsx';

export function VideoPage() {
  const { key } = useParams({ from: '/inside/framed/video/$key' });
  const go = useGo();
  const sheets = useSheets();
  const of = orNone(useQuery(videoQuery(key)));
  const video = of.state === 'ready' ? of.data : null;
  // Beside the page and not before it: a video shows without it too.
  const { data: kept } = useQuery(keptQuery(key));
  const copy = kept && copyOf(key, kept, Date.now());
  const leave = (tab: 'videos' | 'shared') => go(libraryAt({ tab }), { replace: true });
  /** What can be done with it once it's known. */
  const act = (what: (video: VideoDetails) => void) => () => {
    if (video) what(video);
  };
  const remove = act((one) => {
    if (one.mine)
      sheets.open({
        is: 'removeVideos',
        from: 'library',
        keys: [key],
        title: one.title,
        done: () => leave('videos'),
      });
    else void takeOffShared([one]).then(() => leave('shared'));
  });
  return (
    <Video
      of={shown(of, (one) => one && { ...dataOf(one), ...(copy ? { copy } : {}) })}
      onCopy={(keep) => void (keep ? keepFilm(key) : letFilmGo(key))}
      onPlay={(from) => go(watchAt(key, from === 'start' ? { at: 0 } : {}))}
      onRoom={act(({ title }) => sheets.open({ is: 'intoRoom', bring: { title, what: { add: key } } }))}
      onRename={act((one) => sheets.open({ is: 'renameVideo', video: one }))}
      onWatched={(on) => void markWatched([key], on)}
      onLevel={act((one) => sheets.open({ is: 'videoLevel', video: one }))}
      onPlaylist={act(({ title }) => sheets.open({ is: 'save', saving: { title, keys: [key] } }))}
      onOutOf={(id) => {
        const list = video?.playlists.find((one) => one.id === id);
        if (list) void takeOut(list, [key]);
      }}
      {...(video && (video.mine || (video.by && video.visibility === 'unlisted')) ? { onRemove: remove } : {})}
    />
  );
}

function dataOf(video: VideoDetails): VideoData {
  const trouble = troubleOf(video);
  return {
    id: video.key,
    title: video.title,
    poster: video.thumb,
    length: video.length,
    at: video.at,
    watched: video.watched,
    mine: video.mine,
    source: { label: SITE[video.site], ...(video.page ? { href: video.page } : {}) },
    level: video.visibility ?? 'private',
    playlists: video.playlists.map((list) => ({ ...list, href: playlistAt(list.id) })),
    ...(trouble ? { trouble } : {}),
    ...(video.levelFrom ? { levelFrom: video.levelFrom } : {}),
  };
}
