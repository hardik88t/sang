import { useLayoutEffect, useState } from 'react';

/** The box the film lies in: the room's frame marks it, and keeps the same one in every shape of the room. */
export function useStageBox(): HTMLElement | null {
  const [box, setBox] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setBox(document.querySelector<HTMLElement>('[data-stage]')), []);
  return box;
}
