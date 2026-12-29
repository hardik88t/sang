import { type RouteInput, type RouteOutput, routes } from '@sang/protocol';
import type { InfiniteData } from '@tanstack/react-query';
import { api } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import { doIt } from './doIt.ts';
import { videosQuery } from './queries.ts';

const { library, playlists } = routes;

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
