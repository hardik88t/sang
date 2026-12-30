import type { VideoDetails } from '@sang/protocol';
import { t } from '@sang/words';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useGo } from '@/app/go.ts';
import { orNone, shown } from '@/app/loaded.ts';
import { useStore } from '@/app/useStore.ts';
import { device, type FilmHere } from '@/features/downloads/device.ts';
import { canDownload, download } from '@/features/downloads/menu.ts';
import { jobOf } from '@/features/downloads/shown.ts';
import { useFilmsHere } from '@/features/downloads/useDevice.ts';
import { copyOf, keepFilm, keptQuery, letFilmGo } from '@/features/kept/kept.ts';
import { change } from '@/features/library/doIt.ts';
import { libraryAt, playlistAt, watchAt } from '@/features/library/places.ts';
import { soundsQuery, videoQuery } from '@/features/library/queries.ts';
import { addSounds, sending, soundsOf } from '@/features/library/sounds.ts';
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
  const { data: sounds } = useQuery(soundsQuery(key));
  const coming = useStore(sending).filter((one) => one.key === key);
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
    else void change((it) => it.takeOffShared([one]).then(() => leave('shared')));
  });
  const here = useFilmsHere()?.find((film) => film.key === key);
  const keep = () => video && download(video);
  return (
    <Video
      of={shown(
        of,
        (one) =>
          one && {
            ...dataOf(one),
            ...(canDownload(one) || here ? { device: onDevice(here, keep) } : {}),
            ...(copy ? { copy } : {}),
            ...(sounds ? { sound: soundsOf(sounds, coming) } : {}),
          },
      )}
      onDownload={(on) => (on ? keep() : void device.remove(key))}
      onCopy={(on) => void (on ? keepFilm(key) : letFilmGo(key))}
      {...(here?.state === 'done' ? { onExport: () => void device.toFile(key, here.film?.title ?? t('Film')) } : {})}
      onSound={(what) => {
        if ('add' in what) void addSounds(key, what.add);
        else sheets.open({ is: 'removeSound', ...what.remove });
      }}
      onPlay={(from) => go(watchAt(key, from === 'start' ? { at: 0 } : {}))}
      onRoom={act(({ title }) => sheets.open({ is: 'intoRoom', bring: { title, what: { add: key } } }))}
      onRename={act((one) => sheets.open({ is: 'renameVideo', video: one }))}
      onWatched={(on) => void change((it) => it.markWatched([key], on))}
      onLevel={act((one) => sheets.open({ is: 'videoLevel', video: one }))}
      onPlaylist={act(({ title }) => sheets.open({ is: 'save', saving: { title, keys: [key] } }))}
      onOutOf={(id) => {
        const list = video?.playlists.find((one) => one.id === id);
        if (list) void change((it) => it.takeOut(list, [key]));
      }}
      {...(video && (video.mine || (video.by && video.visibility === 'unlisted')) ? { onRemove: remove } : {})}
    />
  );
}

function onDevice(film: FilmHere | undefined, keep: () => void): VideoData['device'] {
  if (!film) return { state: 'none' };
  if (film.state === 'done')
    return {
      state: 'here',
      ...(film.kept ? {} : { note: t('Plays without internet. Sang saved it while you watched') }),
    };
  return { state: 'part', job: jobOf(film, { keep, pause: () => void device.pause(film.key) }) };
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
    source: { label: t(SITE[video.site]), ...(video.page ? { href: video.page } : {}) },
    level: video.visibility ?? 'private',
    playlists: video.playlists.map((list) => ({ ...list, href: playlistAt(list.id) })),
    ...(trouble ? { trouble } : {}),
    ...(video.levelFrom ? { levelFrom: video.levelFrom } : {}),
  };
}
