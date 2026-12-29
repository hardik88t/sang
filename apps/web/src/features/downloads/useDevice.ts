import { shallowEqual } from '@sang/kit';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { meQuery } from '@/app/queries.ts';
import { useSelect, useStore } from '@/app/useStore.ts';
import { type FilmHere, filmsHere, mine } from './device.ts';
import { type AllHere, hereOf } from './here.ts';

/** Also for what is drawn beside the pages, which no route tells who is here. */
const useMe = () => useQuery(meQuery).data?.viewer?.username ?? '';

/** Their films on this device, byte by byte. Null until it has looked. */
export function useFilmsHere(): readonly FilmHere[] | null {
  const me = useMe();
  const films = useStore(filmsHere);
  return useMemo(() => films && mine(films, me), [films, me]);
}

/** How each of their films stands: it changes when one starts or stops, not with every byte. */
export function useHere(): AllHere {
  const me = useMe();
  return useSelect(
    filmsHere,
    (films) => Object.fromEntries(mine(films ?? [], me).map((film) => [film.key, hereOf(film)])),
    shallowEqual,
  );
}
