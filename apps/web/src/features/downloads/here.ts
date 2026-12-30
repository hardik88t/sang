import { total } from '@sang/device-films';
import type { SavedFilm } from './device.ts';

/** How a film stands here. `kept`: whole, and it stays until someone deletes it. `part`: what they saw of it. */
export type Here = 'waiting' | 'saving' | 'paused' | 'failed' | 'part' | 'done' | 'kept';
export type AllHere = Readonly<Partial<Record<string, Here>>>;

export const hereOf = ({ state, kept }: Pick<SavedFilm, 'state' | 'kept'>): Here => {
  if (state === 'done') return kept ? 'kept' : 'done';
  return kept ? state : 'part';
};
export const isWhole = (here: Here | undefined) => here === 'done' || here === 'kept';
export const isComing = (here: Here | undefined) => here === 'waiting' || here === 'saving';

/** How much of one that is being saved is here, in percent. Rounded down: 100 is when all of it is. */
export function partHere(film: Pick<SavedFilm, 'state' | 'size' | 'have'> | undefined): number | null {
  if (!film?.size || !['waiting', 'saving', 'paused'].includes(film.state)) return null;
  return Math.floor((total(film.have) / film.size) * 100);
}
