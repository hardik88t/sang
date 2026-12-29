import type { Followed, PartialWhy, PlaylistCard, Site, VideoCard } from '@sang/protocol';
import type * as z from 'zod/mini';
import type { FilmView, PlaylistView } from '@/ui';
import { LEVEL } from '@/ui';
import { playlistAt, type WatchPlace, watchAt } from './places.ts';

// What the server says of videos and playlists, as cards and rows show it.

export const SITE: Record<Site, string> = { drive: 'Google Drive', youtube: 'YouTube', link: 'Link', zip: 'Zip' };
export const FOLLOWS: Record<Followed, string> = {
  drive_folder: 'Google Drive folder',
  youtube_playlist: 'YouTube playlist',
  zip: 'zip',
};
/** Why some of what a playlist follows is missing. */
export const PARTLY: Record<z.infer<typeof PartialWhy>, string> = {
  nokey: 'These are the newest ones: YouTube shows no more without a key. Whoever runs this Sang can add one.',
  off: 'These are the newest ones: the YouTube Data API isn’t turned on for this Sang’s key.',
  blocked: 'These are the newest ones: this Sang’s Google key isn’t allowed to ask YouTube.',
  limit: 'These are the newest ones: Sang asked YouTube too much today. The rest come tomorrow.',
  refused: 'These are the newest ones: YouTube didn’t give the rest.',
  long: 'These are the first ones: it holds more than a playlist can.',
};

/** What's wrong with it, in the few words a row has room for. */
export const troubleOf = (video: VideoCard): string | undefined =>
  video.closed ? 'You can’t open it any more' : video.failing ? 'It didn’t open the last time' : undefined;

/** Where it's from and what's special about it. `inside`: the playlist it's shown in says the rest. */
function about(video: VideoCard, inside: boolean): string {
  const said = [
    video.hidden && 'Hidden',
    video.folder,
    video.by && `Shared by ${video.by}`,
    !video.folder && SITE[video.site],
    !inside && video.mine && video.visibility && video.visibility !== 'private' && LEVEL[video.visibility].label,
  ];
  return said.filter(Boolean).join(' · ');
}

export function filmView(video: VideoCard, place?: WatchPlace): FilmView {
  const trouble = troubleOf(video);
  return {
    id: video.key,
    title: video.title,
    href: watchAt(video.key, place),
    poster: video.thumb,
    length: video.length,
    at: video.at,
    watched: video.watched,
    sub: about(video, Boolean(place?.list)),
    ...(trouble ? { trouble } : {}),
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
