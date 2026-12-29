import { createStore } from '@sang/kit';
import { useEffect } from 'react';
import { native } from '@/app/native.ts';
import { useStore } from '@/app/useStore.ts';

const NEVER = createStore({ on: false });

/**
 * In the app, leaving it while something goes on in the room (`going`) makes the room a small window over
 * the other apps. True while it is one.
 */
export function useSmallWindow(going: boolean): boolean {
  const { pip } = native();
  const { on } = useStore<{ on: boolean }>(pip?.state ?? NEVER);
  useEffect(() => {
    if (!going) return;
    // From where the film is, so that it shrinks from there. It moves when the phone is turned.
    const tell = () => {
      const at = document.querySelector('[data-stage]')?.getBoundingClientRect();
      const [x = 0, y = 0, w = 0, h = 0] = at ? [at.x, at.y, at.width, at.height].map(Math.round) : [];
      if (!pip?.state.get().on) pip?.configure({ auto: true, w: 16, h: 9, ...(w ? { rect: { x, y, w, h } } : {}) });
    };
    tell();
    window.addEventListener('resize', tell);
    return () => {
      window.removeEventListener('resize', tell);
      pip?.configure({ auto: false, w: 16, h: 9 });
    };
  }, [going, pip]);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-alone', on);
  }, [on]);
  return on;
}
