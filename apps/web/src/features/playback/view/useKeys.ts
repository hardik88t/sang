import { useEffect, useRef } from 'react';
import { useStage } from '@/screens/room/stage.ts';
import { nextSpeed, typedElsewhere, whatKey } from '../hands/keys.ts';
import type { Playback } from '../playback.ts';
import { toggleCaptions } from './FilmControls.tsx';

/** A sheet or a menu's window. A line of news at the bottom says it's a dialog too, and is in nobody's way. */
const OPEN = '[role=dialog]:not([aria-modal=false])';
const VOLUME_KEYS = ['ArrowUp', 'ArrowDown'];

/** The keyboard, while the film has the page to itself and nothing lies over it. Emoji keys belong to the emoji bar. */
export function useKeys(
  { player, look, alone }: Playback,
  does: { full(on: boolean): void; small(): void; add(): void },
) {
  const frame = useStage();
  const latest = useRef({ frame, does });
  latest.current = { frame, does };
  const caption = useRef<{ id: string | null }>({ id: null });
  useEffect(() => {
    if (frame.mini) return;
    const press = (e: KeyboardEvent) => {
      const { frame, does } = latest.current;
      const full = frame.layout === 'side' || frame.layout === 'tall';
      if (e.defaultPrevented || typedElsewhere(e.target, e.key) || document.querySelector(OPEN)) return;
      if (e.key === 'Escape' && full) return does.full(false);
      const means = whatKey(e);
      if (!means) return;
      // Up and down also scroll a list someone is reading.
      if (VOLUME_KEYS.includes(e.key) && (e.target as Element).closest('aside')) return;
      const { view } = player.room.get();
      const { length } = player.clock.get();
      switch (means.do) {
        case 'toggle':
        case 'next':
          player.do({ do: means.do });
          break;
        case 'by':
          player.do(means);
          break;
        case 'part':
          if (length) player.seek(length * means.of);
          break;
        case 'speed':
          if (view) player.do({ do: 'rate', rate: nextSpeed(view.rate, means.way) });
          break;
        case 'volume': {
          const { level, muted } = player.volume.get();
          player.setVolume((muted ? 0 : level) + means.by);
          break;
        }
        case 'mute':
          player.setMuted(!player.volume.get().muted);
          break;
        case 'captions':
          toggleCaptions(player, caption.current);
          break;
        case 'fullscreen':
          does.full(!full);
          break;
        case 'cinema':
          frame.setSide(frame.side ? null : alone ? 'queue' : 'chat');
          break;
        case 'chat':
          if (alone) return;
          frame.setSide(frame.side === 'chat' ? null : 'chat');
          break;
        case 'mini':
          does.small();
          break;
        case 'small':
          void player.toggleSmall();
          break;
        case 'add':
          does.add();
          break;
        case 'help':
          look.set({ keys: true });
          break;
        default:
          return;
      }
      e.preventDefault();
      frame.wake();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [frame.mini, player, look, alone]);
}
