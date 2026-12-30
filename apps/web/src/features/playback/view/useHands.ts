import { realTimers } from '@sang/kit';
import { t } from '@sang/words';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useStage } from '@/screens/room/stage.ts';
import { clock } from '@/ui';
import { bindGestures, createGestures, type Stage } from '../hands/gestures.ts';
import type { Playback } from '../playback.ts';

/** What the film says back to a finger. */
export interface HandWords {
  /** "12:34 · +0:20", "Zoom 1.4×" */
  text: string | null;
  /** Skipped at a side: seconds in all, below zero to the left. `n` changes with each tap. */
  skip: { secs: number; n: number } | null;
}

const PULL = 0.48;
const SMALL_PX = 80;
const SKIP_MS = 700;
const WORDS_MS = 700;
/** The rest of the movement that left fullscreen isn't meant for the film. */
const LEFT_MS = 450;

/** Fingers and mouse on the film. `picture` follows a finger that pulls it down. */
export function useHands(
  on: RefObject<HTMLElement | null>,
  picture: RefObject<HTMLElement | null>,
  { player, look }: Playback,
  does: { full(on: boolean): void; small(): void; lockedTap(): void },
): HandWords {
  const [words, setWords] = useState<HandWords>({ text: null, skip: null });
  const frame = useStage();
  const latest = useRef({ frame, does });
  latest.current = { frame, does };

  useEffect(() => {
    const el = on.current;
    if (!el) return;
    let leftAt = -Infinity;
    let hide = 0;
    let n = 0;
    const show = (next: Partial<HandWords>, ms?: number) => {
      window.clearTimeout(hide);
      setWords((now) => ({ ...now, ...next }));
      if (ms) hide = window.setTimeout(() => setWords({ text: null, skip: null }), ms);
    };
    const wide = () => latest.current.frame.layout === 'side' || latest.current.frame.layout === 'tall';
    const stage = (): Stage => {
      const box = el.getBoundingClientRect();
      const { view } = player.room.get();
      const { length } = player.clock.get();
      return {
        left: box.left,
        width: box.width,
        height: box.height,
        time: player.time(),
        length: player.movie.get().live ? null : length,
        playing: Boolean(view?.running),
        zoom: look.get().zoom,
        fullscreen: wide(),
      };
    };
    /** While it's locked a touch only says how to unlock it. */
    const free = () => {
      if (!look.get().locked) return true;
      latest.current.does.lockedTap();
      return false;
    };
    const gestures = createGestures(
      stage,
      {
        tap() {
          if (!free()) return;
          const { awake, wake, rest } = latest.current.frame;
          if (awake) rest();
          else wake();
        },
        click: () => player.do({ do: 'toggle' }),
        doubleClick: () => latest.current.does.full(latest.current.frame.layout !== 'side'),
        skip(by, total) {
          if (!free()) return;
          player.do({ do: 'by', secs: by });
          show({ skip: { secs: total, n: ++n } }, SKIP_MS);
        },
        boost(down) {
          if (down && look.get().locked) return;
          player.do({ do: 'boost', on: down });
          if (down) navigator.vibrate?.(15);
        },
        scrub(at) {
          if (look.get().locked) return;
          look.set({ finding: at?.to ?? null });
          const sign = at && at.by < 0 ? '−' : '+';
          show({ text: at && `${clock(at.to)} · ${sign}${clock(Math.abs(at.by))}` });
        },
        seek: (to) => free() && player.seek(to),
        zoom(to) {
          if (look.get().locked) return;
          look.set({ zoom: to });
          show({ text: to.scale > 1 ? t('Zoom {n}×', { n: to.scale.toFixed(1) }) : t('Whole picture') }, WORDS_MS);
        },
        pull(y) {
          const film = picture.current;
          if (!film || look.get().locked) return;
          film.style.transition = y ? 'none' : '';
          film.style.translate = y ? `0 ${Math.round(y * PULL)}px` : '';
          film.style.scale = y ? String(1 - y / 1800) : '';
        },
        swipe(way, far) {
          if (!free()) return;
          const { does, frame } = latest.current;
          if (wide()) {
            if (frame.layout === 'side' && way === 'up') return;
            if (way === 'down' && frame.layout === 'tall' && frame.side) return frame.setSide(null);
            leftAt = performance.now();
            does.full(false);
          } else if (way === 'up') does.full(true);
          else if (far > SMALL_PX && performance.now() - leftAt > LEFT_MS) does.small();
        },
      },
      realTimers,
    );
    const off = bindGestures(el, gestures, () => player.movie.get().tap === 'sound'); // it brings the sound
    return () => {
      window.clearTimeout(hide);
      off();
    };
  }, [on, picture, player, look]);
  return words;
}
