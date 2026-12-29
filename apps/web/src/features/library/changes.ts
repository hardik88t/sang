import { type RouteInput, type RouteOutput, routes, type VideoCard } from '@sang/protocol';
import type { InfiniteData } from '@tanstack/react-query';
import { api, sentence } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import { count, say } from '@/ui';
import { editVideos, refresh, videosQuery } from './queries.ts';

// What people do with videos, shown at once and put right if the server says no.

const { library, playlists } = routes;

/** True when it was done. The person is told when it wasn't. */
async function doIt(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    say(sentence(error), { bad: true });
    return false;
  } finally {
    refresh();
  }
}

export function markWatched(keys: readonly string[], watched: boolean) {
  editVideos(keys, (video) => ({ ...video, watched }));
  return doIt(() => api(library.watched, { keys: [...keys], watched }));
}

export function forgetPlayed(keys: readonly string[]) {
  for (const list of ['history', 'going']) editVideos(keys, () => null, list);
  return doIt(() => api(library.forgetPlayed, { keys: [...keys] }));
}

/** Off their pages. What's public is there for everyone, so it stays. */
export async function takeOffShared(videos: readonly VideoCard[]) {
  const theirs = videos.filter((video) => video.visibility !== 'public');
  if (theirs.length < videos.length)
    say('What’s public is listed for everyone, so it stays', { bad: theirs.length === 0 });
  const keys = theirs.map((video) => video.key);
  editVideos(keys, () => null, 'shared');
  if (keys.length) await doIt(() => Promise.all(keys.map((id) => api(library.forget, { kind: 'video', id }))));
}

/** Out of their Library, or by the admin out of someone else's. */
export const removeVideos = (keys: readonly string[], by?: string) =>
  doIt(() => api(library.remove, { keys: [...keys], ...(by ? { by } : {}) }));

const MOST_UNDO = 20;
/** Out of a playlist. `order`: all its videos, so that Undo can put them back where they were. */
export async function takeOut(
  playlist: { id: string; name: string },
  keys: readonly string[],
  order: readonly string[],
) {
  editVideos(keys, () => null, playlist.id);
  if (!(await doIt(() => api(playlists.takeOut, { id: playlist.id, keys: [...keys] })))) return;
  const undo = () =>
    void doIt(async () => {
      await api(playlists.put, { id: playlist.id, keys: [...keys] });
      // In the playlist's order, so the one before is always in its place already.
      for (const key of order.filter((one) => keys.includes(one)))
        await api(playlists.move, { id: playlist.id, key, after: order[order.indexOf(key) - 1] ?? null });
    });
  say(`Took ${count(keys.length, 'video')} out of ${playlist.name}`, {
    ...(keys.length <= MOST_UNDO ? { action: { label: 'Undo', onClick: undo } } : {}),
  });
}

export function hideVideos(playlist: string, keys: readonly string[], hidden: boolean) {
  editVideos(keys, (video) => ({ ...video, hidden }), playlist);
  return doIt(() => api(playlists.hide, { id: playlist, keys: [...keys], hidden }));
}

type Videos = InfiniteData<RouteOutput<typeof library.videos>, string>;
/** From one place in the playlist to another, both counted among what's shown. */
export function moveVideo(playlist: string, from: number, to: number) {
  const { queryKey } = videosQuery({ in: playlist as RouteInput<typeof library.videos>['in'] });
  const data = queryClient.getQueryData<Videos>(queryKey);
  const all = data?.pages.flatMap((page) => page.videos) ?? [];
  const [moved] = all.splice(from, 1);
  if (!data || !moved || from === to) return;
  all.splice(to, 0, moved);
  let at = 0;
  const pages = data.pages.map((page) => {
    const videos = all.slice(at, at + page.videos.length);
    at += videos.length;
    return { ...page, videos };
  });
  queryClient.setQueryData<Videos>(queryKey, { ...data, pages });
  void doIt(() => api(playlists.move, { id: playlist, key: moved.key, after: all[to - 1]?.key ?? null }));
}
