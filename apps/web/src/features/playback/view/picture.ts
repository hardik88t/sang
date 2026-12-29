import { type RefObject, useEffect } from 'react';
import type { Playback } from '../playback.ts';

export interface Picture {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Keeps `playback.picture`: where the film's own picture is in its box, for what is drawn around it. */
export function usePicture(place: RefObject<HTMLElement | null>, { player, look, picture }: Playback) {
  useEffect(() => {
    const box = place.current?.closest<HTMLElement>('[data-stage]');
    if (!box) return;
    let asked = 0;
    const measure = () => {
      asked = 0;
      const on = player.movie.get().on === 'youtube' ? null : player.picture();
      const from = box.getBoundingClientRect();
      const next = on && { x: on.x - from.x, y: on.y - from.y, w: on.width, h: on.height };
      const now = picture.get();
      const same = next === now || (next && now && near(next, now));
      if (!same) picture.set(next);
    };
    // Once for everything that changed in one go, when it has been laid out.
    const soon = () => {
      asked ||= requestAnimationFrame(measure);
    };
    const size = new ResizeObserver(soon);
    size.observe(box);
    const stops = [player.movie.subscribe(soon), look.subscribe(soon)];
    soon();
    return () => {
      cancelAnimationFrame(asked);
      size.disconnect();
      for (const stop of stops) stop();
      picture.set(null);
    };
  }, [place, player, look, picture]);
}
const near = (a: Picture, b: Picture) =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
