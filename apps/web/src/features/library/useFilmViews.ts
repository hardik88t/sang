import type { VideoCard } from '@sang/protocol';
import { useMemo } from 'react';
import type { FilmView } from '@/ui';
import type { AllHere } from '../downloads/here.ts';
import { filmViews } from './view.ts';

/** Videos as the rows of a list show them, `list` being the playlist they're in. */
export function useFilmViews(videos: readonly VideoCard[], here: AllHere, list?: string): readonly FilmView[] {
  const views = useMemo(() => filmViews(list), [list]);
  return useMemo(() => views(videos, here), [views, videos, here]);
}
