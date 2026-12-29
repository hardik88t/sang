import { queryClient } from '@/app/queries.ts';
import type { LibraryView } from '@/screens/library/Library.tsx';
import { homeQuery, inLibrary, playlistQuery, playlistsQuery, videoQuery, videosQuery } from './queries.ts';

// What a page shows is asked for while its code is still on the way, or as a finger comes near the link to it.

export const home = () => void queryClient.prefetchQuery(homeQuery);
export const video = (key: string) => void queryClient.prefetchQuery(videoQuery(key));
export function playlist(id: string) {
  void queryClient.prefetchQuery(playlistQuery(id));
  void queryClient.prefetchInfiniteQuery(videosQuery({ in: id as Parameters<typeof videosQuery>[0]['in'] }));
}
export function library(view: LibraryView) {
  if (view.tab === 'playlists' || view.tab === 'shared') void queryClient.prefetchQuery(playlistsQuery);
  if (view.tab !== 'playlists') void queryClient.prefetchInfiniteQuery(videosQuery(inLibrary(view)));
}
