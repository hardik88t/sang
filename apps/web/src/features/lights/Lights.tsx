import type { Readable } from '@sang/kit';
import { useLayoutEffect, useMemo } from 'react';
import { useStore } from '@/app/useStore.ts';
import { barsAround, type Picture } from './bars.ts';
import './lights.css';

export const EDGE = { left: 'width', right: 'width', top: 'height', bottom: 'height' } as const;

/**
 * Soft white light in the dark theme: in the blank bars beside the picture, or around the player when
 * there are none. Place it inside `player`, under everything that lies over the film.
 */
export function Lights({
  player,
  picture,
  on,
}: {
  player: HTMLElement | null;
  /** Null for a film whose own bars can't be seen from here (YouTube): the light goes around. */
  picture: Readable<Picture | null>;
  /** A film is on, here, and not in the mini player. */
  on: boolean;
}) {
  const at = useStore(picture);
  // The picture moves whenever its box does, so the box is as fresh as the picture.
  const bars = useMemo(
    () => (player && at ? barsAround({ w: player.clientWidth, h: player.clientHeight }, at) : []),
    [player, at],
  );
  const around = on && !bars.length;
  useLayoutEffect(() => {
    if (!player || !around) return;
    player.dataset.lit = '';
    return () => {
      delete player.dataset.lit;
    };
  }, [player, around]);
  if (!on) return null;
  return bars.map(({ fades, size }) => (
    <div key={fades} aria-hidden="true" className="sang-light" data-fades={fades} style={{ [EDGE[fades]]: size }} />
  ));
}
