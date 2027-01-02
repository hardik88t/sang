import { type RouteInput, type RouteOutput, routes, type VideoCard } from '@sang/protocol';
import { api } from '@/app/api.ts';

const { library } = routes;
type Which = RouteInput<typeof library.videos>['in'];

/** All videos of a playlist in its order, a page at a time. */
export async function* videosIn(playlist: string): AsyncGenerator<VideoCard[]> {
  let cursor: string | null = null;
  do {
    const page: RouteOutput<typeof library.videos> = await api(library.videos, {
      in: playlist as Which,
      ...(cursor ? { cursor } : {}),
    });
    yield page.videos;
    cursor = page.next;
  } while (cursor);
}

/** What a player has to know of a video in a playlist. */
export type Following = Pick<VideoCard, 'key' | 'title' | 'thumb' | 'length'>;
/** A playlist from this video on, as it plays: without what's hidden or can't be opened, but for the video itself.
    Without a key, or `whole`: all of it. */
export async function* playlistFrom(playlist: string, key?: string, whole = !key): AsyncGenerator<Following[]> {
  let begun = whole;
  for await (const videos of videosIn(playlist)) {
    const at = begun ? 0 : videos.findIndex((video) => video.key === key);
    if (at < 0) continue;
    begun = true;
    yield videos
      .slice(at)
      .filter((video) => video.key === key || !(video.hidden || video.closed))
      .map(({ key, title, thumb, length }) => ({ key, title, thumb, length }));
  }
}
