import type { Followed, PlaylistCard, Site, VideoCard } from '@sang/protocol';
import type { FilmView, PlaylistView } from '@/ui';
import { LEVEL } from '@/ui';
import { type AllHere, type Here, isWhole } from '../downloads/here.ts';
import { playlistAt, type WatchPlace, watchAt } from './places.ts';

// What the server says of videos and playlists, as cards and rows show it.

export const SITE: Record<Site, string> = {
  drive: 'Google Drive',
  youtube: 'YouTube',
  link: 'Link',
  zip: 'Zip',
  sang: 'Sang',
};
export const FOLLOWS: Record<Followed, string> = {
  drive_folder: 'Google Drive folder',
  youtube_playlist: 'YouTube playlist',
  zip: 'zip',
};

/** What's wrong with it, in the few words a row has room for. */
export const troubleOf = (video: VideoCard): string | undefined =>
  video.closed ? 'You can’t open it any more' : video.failing ? 'It didn’t open the last time' : undefined;

/** What a download of it is doing. One that's done has a mark on its picture. */
const COMING: Partial<Record<Here, string>> = {
  waiting: 'Waiting to download',
  saving: 'Downloading',
  paused: 'Download paused',
  failed: 'The download stopped',
};

/** "In Friday films and 2 more": which of their playlists it's in. */
const inThem = ([first, ...more]: readonly string[]): string | undefined =>
  first && `In ${first}${more.length ? ` and ${more.length} more` : ''}`;

/** Where it's from and what's special about it. `inside`: the playlist it's shown in says the rest. */
function about(video: VideoCard, inside: boolean, here?: Here): string {
  const said = [
    here && COMING[here],
    video.hidden && 'Hidden',
    video.folder,
    inThem(video.within),
    video.by && `Shared by ${video.by}`,
    !video.folder && SITE[video.site],
    !inside && video.mine && video.visibility && video.visibility !== 'private' && LEVEL[video.visibility].label,
  ];
  return said.filter(Boolean).join(' · ');
}

export function filmView(
  video: VideoCard,
  { place, here }: { place?: WatchPlace; here?: Here | undefined } = {},
): FilmView {
  const trouble = troubleOf(video);
  return {
    id: video.key,
    title: video.title,
    href: watchAt(video.key, place),
    poster: video.thumb,
    length: video.length,
    at: video.at,
    watched: video.watched,
    sub: about(video, Boolean(place?.list), here),
    here: isWhole(here),
    ...(trouble ? { trouble } : {}),
  };
}

/**
 * The same for a whole list, again and again. A video that says the same as the last time is the same object, so of
 * hundreds of rows only those that changed are drawn.
 */
export function filmViews(list?: string) {
  let before = new Map<VideoCard, readonly [Here | undefined, FilmView]>();
  return (videos: readonly VideoCard[], all: AllHere): readonly FilmView[] => {
    const now: typeof before = new Map();
    for (const video of videos) {
      const here = all[video.key];
      const was = before.get(video);
      now.set(
        video,
        was && was[0] === here ? was : [here, filmView(video, { here, ...(list ? { place: { list } } : {}) })],
      );
    }
    before = now;
    return Array.from(now.values(), ([, view]) => view);
  };
}

export const playlistView = (list: PlaylistCard): PlaylistView => ({
  id: list.id,
  name: list.name,
  href: playlistAt(list.id),
  videos: list.videos,
  posters: list.thumbs,
  sub: [list.by ? `by ${list.by}` : LEVEL[list.visibility].label, list.follows && FOLLOWS[list.follows]]
    .filter(Boolean)
    .join(' · '),
});
