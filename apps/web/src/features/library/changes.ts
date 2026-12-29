import { type PlaylistDetails, type RouteInput, type RouteOutput, routes, type VideoCard } from '@sang/protocol';
import type { InfiniteData } from '@tanstack/react-query';
import { api, sentence } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import { count, say } from '@/ui';
import { videosIn } from './playlistFrom.ts';
import { editVideos, refresh, videoQuery, videosQuery } from './queries.ts';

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

/** Off their pages. Undo opens the links again. What's public is there for everyone, so it stays. */
export async function takeOffShared(videos: readonly VideoCard[]) {
  const theirs = videos.filter((video) => video.visibility !== 'public');
  if (!theirs.length) return say('What’s public is listed for everyone, so it stays', { bad: true });
  const keys = theirs.map((video) => video.key);
  let links: (string | null)[] = [];
  const done = await doIt(async () => {
    if (keys.length <= MOST_AGAIN)
      links = (await Promise.all(keys.map((key) => queryClient.fetchQuery(videoQuery(key))))).map((one) => one.share);
    editVideos(keys, () => null, 'shared');
    await Promise.all(keys.map((id) => api(library.forget, { kind: 'video', id })));
  });
  if (done) sayTakenOff(keys.length === 1 ? (theirs[0]?.title ?? '') : count(keys.length, 'video'), links);
}
/** Opening a link is asked for rarely, so the server doesn't take many at once. */
const MOST_AGAIN = 5;

export async function takeOffPlaylist({ id, name, share }: PlaylistDetails) {
  const done = await doIt(() => api(library.forget, { kind: 'playlist', id }));
  if (done) sayTakenOff(name, [share]);
  return done;
}

function sayTakenOff(what: string, links: readonly (string | null)[]) {
  const all = links.filter((share) => share !== null);
  const undo = () => void doIt(() => Promise.all(all.map((share) => api(library.open, { share }))));
  say(`${what} is off your list`, { ...(all.length ? { action: { label: 'Undo', onClick: undo } } : {}) });
}

/** Out of their Library, or by the admin out of someone else's. */
export function removeVideos(keys: readonly string[], by?: string) {
  if (by) editVideos(keys, () => null, 'shared');
  else editVideos(keys, () => null);
  return doIt(() => api(library.remove, { keys: [...keys], ...(by ? { by } : {}) }));
}

const MOST_UNDO = 20;
/** Out of a playlist. Undo puts them back where they were. */
export async function takeOut(playlist: { id: string; name: string }, keys: readonly string[]) {
  const undoable = keys.length <= MOST_UNDO;
  let order: string[] = [];
  const done = await doIt(async () => {
    // Asked before they go, because afterwards nobody knows where they were.
    if (undoable) for await (const videos of videosIn(playlist.id)) order = [...order, ...videos.map((one) => one.key)];
    editVideos(keys, () => null, playlist.id);
    await api(playlists.takeOut, { id: playlist.id, keys: [...keys] });
  });
  if (!done) return;
  const undo = () =>
    void doIt(async () => {
      await api(playlists.put, { id: playlist.id, keys: [...keys] });
      // In the playlist's order, so the one before is always in its place already.
      for (const key of order.filter((one) => keys.includes(one)))
        await api(playlists.move, { id: playlist.id, key, after: order[order.indexOf(key) - 1] ?? null });
    });
  say(`Took ${count(keys.length, 'video')} out of ${playlist.name}`, {
    ...(undoable ? { action: { label: 'Undo', onClick: undo } } : {}),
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
