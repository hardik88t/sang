import { type QueueState, routes } from '@sang/protocol';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ask } from '@/app/api.ts';

/** What Sang knows of a film in the queue, beside its title. */
export interface FilmCard {
  thumb: string | null;
  length: number | null;
}
/** The server is asked about so many at a time. */
const MOST = 100;

/** Pictures and lengths for what is on, what comes next and what was on before, by the films' keys. */
export function useCards(queue: QueueState | null, room?: string): ReadonlyMap<string, FilmCard> {
  const all = queue ? [queue.now, ...queue.items, ...queue.earlier] : [];
  // In order of their keys, so that moving one asks for nothing.
  const keys = [...new Set(all.flatMap((item) => item?.key ?? []))].slice(0, MOST).sort().join(',');
  const { data } = useQuery({
    ...ask(routes.films.cards, { keys, ...(room ? { room } : {}) }),
    enabled: keys !== '',
    placeholderData: keepPreviousData,
  });
  return useMemo(() => new Map(data?.videos.map(({ key, thumb, length }) => [key, { thumb, length }])), [data]);
}
