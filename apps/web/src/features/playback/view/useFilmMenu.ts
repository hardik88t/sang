import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { type MenuGroups, whenQuiet } from '@/ui';
import type { Player } from '../player/player.ts';
import type { FilmDoings, FilmMenu } from './filmMenu.ts';

const NOTHING: FilmMenu = () => [];

/** The film's own lines for the ⋮. They come once the page is up, which doesn't wait for them. */
export function useFilmMenu(player: Player, room: string | undefined, save: FilmDoings['save']): MenuGroups {
  const navigate = useNavigate();
  const [menu, setMenu] = useState<FilmMenu>(() => NOTHING);
  useEffect(() => {
    let stop = () => {};
    let isGone = false;
    const cancel = whenQuiet(() => {
      import('./filmMenu.ts').then(
        ({ followFilmMenu }) => {
          if (!isGone) stop = followFilmMenu(player, room, (next) => setMenu(() => next));
        },
        () => {}, // Without a connection they aren't offered, and the film plays all the same.
      );
    });
    return () => {
      isGone = true;
      cancel();
      stop();
    };
  }, [player, room]);
  return menu({ details: (key) => void navigate({ to: '/video/$key', params: { key } }), save });
}
