import type { VideoCard } from '@sang/protocol';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { loaded, shown } from '@/app/loaded.ts';
import type { Loaded } from '@/ui';
import { videosQuery } from './queries.ts';

export interface Videos {
  videos: readonly VideoCard[];
  /** How many there are, of which these are the first. */
  total: number;
  /** Only while there are more. */
  more?: () => void;
  loadingMore: boolean;
}

/** A list of videos as far as it has been read. */
export function useVideos(asked: Parameters<typeof videosQuery>[0], enabled = true): Loaded<Videos> {
  const query = useInfiniteQuery({ ...videosQuery(asked), enabled });
  const pages = query.data?.pages;
  const videos = useMemo(() => pages?.flatMap((page) => page.videos) ?? [], [pages]);
  return shown(loaded(query), (data) => ({
    videos,
    total: data.pages[0]?.total ?? videos.length,
    loadingMore: query.isFetchingNextPage,
    ...(query.hasNextPage ? { more: () => void query.fetchNextPage() } : {}),
  }));
}
