import { useEffect, useState } from 'react';
import { type MenuAction, whenQuiet } from '@/ui';
import type { Player } from '../playback/player/player.ts';

/**
 * The line in the player's ⋮ to have what is on here for later. It comes once the page is up, which doesn't wait for it.
 * `room`: being in it may be all that lets them see the film.
 */
export function useDownloadLine(player: Player, room?: string): MenuAction | false {
  const [line, setLine] = useState<MenuAction | false>(false);
  useEffect(() => {
    let stop = () => {};
    let isGone = false;
    const cancel = whenQuiet(() => {
      import('./playerLine.ts').then(
        ({ followLine }) => {
          if (!isGone) stop = followLine(player, room, setLine);
        },
        () => {}, // Without a connection it isn't offered, and the film plays all the same.
      );
    });
    return () => {
      isGone = true;
      cancel();
      stop();
    };
  }, [player, room]);
  return line;
}
