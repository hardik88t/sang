import type { Item } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { useSelect } from '@/app/useStore.ts';
import type { Player } from '../playback/player/player.ts';

/** Once the film is over and nothing waits: the one after it in the folder it came from. */
export function useNextEpisode({ room }: Player): Item | null {
  const over = useSelect(room, ({ view, film, queue }) =>
    view?.over && film && film.kind !== 'shared' && !queue?.items.length ? film.key : null,
  );
  const { data } = useQuery({
    queryKey: ['next episode', over],
    queryFn: async () => (await import('./nextEpisode.ts')).nextEpisode(over ?? ''),
    enabled: over !== null,
  });
  return over ? (data ?? null) : null;
}
