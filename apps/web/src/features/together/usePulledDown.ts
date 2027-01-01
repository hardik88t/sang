import { useEffect } from 'react';
import { useStage } from '@/screens/room/stage.ts';
import { pullDown } from '@/ui/gestures/pull-down.ts';

/** Under the film, the queue and the people close with a pull down, as they close aside beside it. Here and not in
    the frame: someone watching alone has neither, and shouldn't wait for this. */
export function usePulledDown() {
  const { layout, side, setSide } = useStage();
  const isUnder = layout === 'upright' || layout === 'tall';
  useEffect(() => {
    const box = isUnder && side && document.querySelector<HTMLElement>('[data-pulls]');
    return box ? pullDown(box, () => setSide(null)) : undefined;
  }, [isUnder, side, setSide]);
}
