import type { FilmView } from '@/ui';
import { watchAt } from '../library/places.ts';
import type { SavedFilm } from './device.ts';

/** As it was when it was saved: all there is without a connection. */
export function savedView({ key, film }: Pick<SavedFilm, 'key' | 'film'>): FilmView {
  const { title = 'A video', length = null, poster = null } = film ?? {};
  return { id: key, title, href: watchAt(key), poster, length };
}
