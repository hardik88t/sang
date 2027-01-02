import { type QueueState, routes } from '@sang/protocol';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/app/api.ts';
import { rowsOf } from './order.ts';

/** What Sang knows of a film in the queue, beside its title. */
export interface FilmCard {
  thumb: string | null;
  length: number | null;
}
/** The server is asked about so many at a time. */
const MOST = 100;

const NONE: ReadonlyMap<string, FilmCard> = new Map();

/** Pictures and lengths for all of the queue, by the films' keys. */
export function useCards(queue: QueueState | null, room?: string): ReadonlyMap<string, FilmCard> {
  // In order of their keys, so that moving one asks for nothing.
  const keys = [...new Set(queue ? rowsOf(queue).map((item) => item.key) : [])].sort();
  const { cards } = routes.films;
  const { data } = useQuery({
    queryKey: [cards.path, { keys: keys.join(','), room }],
    queryFn: async ({ signal }) => {
      const asked = Array.from({ length: Math.ceil(keys.length / MOST) }, (_, n) =>
        api(cards, { keys: keys.slice(n * MOST, (n + 1) * MOST).join(','), ...(room ? { room } : {}) }, signal),
      );
      const answers = await Promise.all(asked);
      return new Map(answers.flatMap(({ videos }) => videos.map((v): [string, FilmCard] => [v.key, v])));
    },
    enabled: keys.length > 0,
    placeholderData: keepPreviousData,
  });
  return data ?? NONE;
}
