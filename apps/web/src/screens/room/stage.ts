import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RoomLayout } from './layout.ts';

/** What can stand beside the film, or under it on an upright phone. */
export type Side = 'chat' | 'queue' | 'people';

/** What the frame tells whatever lies in it. */
export interface Stage {
  layout: RoomLayout;
  /** The room is small, in a corner of another page. */
  mini: boolean;
  /** The app's small window over other apps: only the film with the faces on it, or only the faces. */
  alone: 'film' | 'faces' | null;
  /** The controls are in sight. */
  awake: boolean;
  wake: () => void;
  /** Out of sight at once: a tap on the film while they show. */
  rest: () => void;
  side: Side | null;
  setSide: (side: Side | null) => void;
}
const none = () => {};
export const StageContext = createContext<Stage>({
  layout: 'wide',
  mini: false,
  alone: null,
  awake: true,
  wake: none,
  rest: none,
  side: null,
  setSide: none,
});
export const useStage = (): Stage => use(StageContext);

const FADE_AFTER = 2200;

/** The controls come with a tap or a moving mouse and go again while the film runs. `stay`: it is paused,
    or somebody is in the middle of something. */
export function useAwake(stay: boolean) {
  const [awake, setAwake] = useState(true);
  const timer = useRef<number>(undefined);
  const staying = useRef(stay);
  staying.current = stay;
  const wake = useCallback(() => {
    window.clearTimeout(timer.current);
    setAwake(true);
    if (!staying.current) timer.current = window.setTimeout(() => setAwake(false), FADE_AFTER);
  }, []);
  const rest = useCallback(() => {
    window.clearTimeout(timer.current);
    setAwake(false);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: play and pause both show them, and start the clock anew
  useEffect(() => {
    wake();
    return () => window.clearTimeout(timer.current);
  }, [stay, wake]);
  return { awake, wake, rest };
}

/** Each way of lying in the window remembers its own side window. Lying down or going fullscreen starts with only the film.
    `base` is what an upright window has under the film: the chat, or the queue for someone watching alone. */
export function useSide(layout: RoomLayout, base: Side) {
  const [open, setOpen] = useState<Record<RoomLayout, Side | null>>({
    upright: base,
    wide: base === 'chat' ? base : null,
    side: null,
    tall: null,
  });
  const [was, setWas] = useState(layout);
  if (was !== layout) {
    setWas(layout);
    setOpen((now) => ({ ...now, side: null, tall: null, upright: base }));
  }
  const setSide = useCallback(
    // An upright window always has something there: closing what lies over it goes back to it.
    (side: Side | null) => setOpen((now) => ({ ...now, [layout]: side ?? (layout === 'upright' ? base : null) })),
    [layout, base],
  );
  return useMemo(() => ({ side: open[layout], setSide }), [open, layout, setSide]);
}
