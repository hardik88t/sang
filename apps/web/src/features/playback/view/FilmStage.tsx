import { t } from '@sang/words';
import { ChevronsLeft, ChevronsRight, LockOpen } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { Button, cx } from '@/ui';
import type { Playback } from '../playback.ts';
import { Captions } from './Captions.tsx';
import { Cover, CoverButtons } from './Cover.tsx';
import { usePicture } from './picture.ts';
import { useHands } from './useHands.ts';

export interface FilmStageProps {
  playback: Playback;
  /** What stands there while nothing is on: `NoFilm`. */
  empty: ReactNode;
  /** Words on the film say what it waits for. */
  said: boolean;
  onFull: (on: boolean) => void;
  /** The film goes to a corner, and the page behind it comes back. */
  onSmall: () => void;
  /** Look for another film: this one won't play. */
  onPick: () => void;
  keys?: ReactNode;
}

const UNLOCK_MS = 2_000;

/** The film with what belongs to it alone: the picture, captions, touches, and words when it can't play. */
export function FilmStage({ playback, empty, said, onFull, onSmall, onPick, keys }: FilmStageProps) {
  const { player, look } = playback;
  const { mini } = useStage();
  const place = useRef<HTMLDivElement>(null);
  const hands = useRef<HTMLDivElement>(null);
  const on = useSelect(player.movie, (m) => m.on);
  const boost = useSelect(player.room, (r) => r.view?.boost?.name ?? null);
  const nothing = useSelect(player.movie, (m) => m.stage === 'none');
  const opening = useSelect(player.room, (r) => r.view?.opening ?? null);
  // Until the room has said what's on, nobody knows that it's nothing.
  const known = useSelect(player.room, (r) => r.view !== null);
  const { zoom, fill, locked } = useStore(look);
  const [asked, setAsked] = useState(0); // a touch while it's locked

  // The player's own element: put in once, and it stays while the page around it changes.
  useEffect(() => {
    place.current?.append(player.box);
    return () => player.box.remove();
  }, [player]);
  usePicture(place, playback);
  useEffect(() => {
    player.box.dataset.on = on;
    player.box.toggleAttribute('data-fill', fill);
  }, [player, on, fill]);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(0), UNLOCK_MS);
    return () => clearTimeout(timer);
  }, [asked]);

  const words = useHands(hands, place, playback, {
    full: onFull,
    small: onSmall,
    lockedTap: () => setAsked((n) => n + 1),
  });
  const { skip, text } = words;
  const wide = mini || zoom.scale === 1;
  return (
    <div className="relative size-full overflow-hidden [container-type:size]">
      <div
        ref={place}
        data-film
        aria-busy={!known || undefined}
        className="absolute inset-0 transition-[translate,scale] duration-(--quick)"
        style={wide ? undefined : { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}
      />
      <Cover playback={playback} said={said} />
      {!mini && <Captions playback={playback} />}
      {/* Every touch on the film lands here. YouTube's own frame gets none. */}
      <div ref={hands} className={cx('absolute inset-0 touch-none select-none', (nothing || mini) && 'hidden')} />
      {nothing && known && !opening && <div className="absolute inset-0">{empty}</div>}
      <CoverButtons playback={playback} onPick={onPick} />
      {keys}

      {boost !== null && !mini && (
        <p className="words-on-film pointer-events-none absolute inset-x-0 top-3 text-center font-semibold text-label">
          {t('2× for everyone')}
        </p>
      )}
      {text && (
        <p
          aria-hidden
          className="words-on-film numbers pointer-events-none absolute inset-x-0 top-[14%] text-center font-voice text-title"
        >
          {text}
        </p>
      )}
      {skip && (
        <div
          key={`${skip.secs < 0} ${skip.n}`}
          aria-hidden
          className={cx(
            'words-on-film pointer-events-none absolute inset-y-0 grid w-[38%] place-items-center bg-white/12 opacity-100 transition-opacity duration-(--enter) starting:opacity-0',
            skip.secs < 0 ? 'left-0 rounded-r-full' : 'right-0 rounded-l-full',
          )}
        >
          <span className="numbers flex items-center gap-1 font-semibold text-body">
            {skip.secs < 0 ? <ChevronsLeft size={24} aria-hidden /> : null}
            {t('{n} s', { n: Math.abs(skip.secs) })}
            {skip.secs > 0 ? <ChevronsRight size={24} aria-hidden /> : null}
          </span>
        </div>
      )}
      {locked && asked > 0 && (
        // High enough that a second tap in the same place can't skip once it's gone.
        <div className="absolute inset-x-0 bottom-[22%] grid place-items-center">
          <Button look="film" icon={LockOpen} onClick={() => look.set({ locked: false })}>
            {t('Tap to unlock')}
          </Button>
        </div>
      )}
    </div>
  );
}
