import { derive } from '@sang/kit';
import type { MenuAction } from '@/ui';
import type { Player } from '../playback/player/player.ts';
import { canKeep, filmHere, filmsHere } from './device.ts';
import { deviceFilms } from './films.ts';
import { hereOf } from './here.ts';
import { downloadLine } from './menu.ts';

/** What ⋮ of the player offers to have what is on here for later. Tells it now, and each time it's another line. */
export function followLine(player: Player, room: string | undefined, tell: (line: MenuAction | false) => void) {
  const now = derive([player.room, filmsHere], ({ film }) => {
    if (!canKeep() || film?.kind !== 'film') return null;
    const saved = filmHere(film.key).get();
    return { film, here: saved && deviceFilms.isMine(saved) ? hereOf(saved) : undefined };
  });
  let last: string | null = null;
  const look = () => {
    const at = now.get();
    const name = at && `${at.film.key} ${at.film.title} ${at.here}`;
    if (name === last) return;
    last = name;
    tell(at ? downloadLine(at.film, at.here, room) : false);
  };
  look();
  return now.subscribe(look);
}
