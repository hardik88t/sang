import { Pause, Play, RotateCcw } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { cx, type Icon, IconButton, useMedia } from '@/ui';
import { useStage } from './stage.ts';
import { toggleLabel } from './words.ts';

/** A button on the film. `on`: what it opens is open, or what it turns on is on. */
export function FilmButton({
  label,
  icon,
  on,
  onClick,
  dot,
  className,
  ref,
}: {
  label: string;
  icon: Icon;
  on?: boolean;
  onClick: () => void;
  dot?: ReactNode;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <IconButton
      ref={ref}
      label={label}
      icon={icon}
      aria-pressed={on}
      onClick={onClick}
      dot={dot}
      look="clear"
      className={cx(on && 'bg-white/25', className)}
    />
  );
}

/** Something new behind a button: a message while the chat is away. */
export const NewDot = () => <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-live" />;

export interface ControlsProps {
  playing: boolean;
  /** At its end, with nothing after it. */
  over?: boolean;
  /** Nobody else is moved by it. */
  alone?: boolean;
  /** Words stand in the middle of the film, or something to press. */
  covered?: boolean;
  onToggle: () => void;
  /** "0:42 / 1:52:10", or "−1:51:28 / 1:52:10" */
  time: string;
  /** A tap on it goes from one to the other. */
  turnTime?: { label: string; turn: () => void } | undefined;
  /** Right after the time: the speed, when it isn't the usual one. */
  beside?: ReactNode;
  /** The line to seek on. On an upright phone it lies on the film's lower edge, from side to side. */
  seek: ReactNode;
  /** After play on a laptop: the volume. */
  start?: ReactNode;
  /** At the end, in this order: call, queue, chat, settings, lock, small window, fullscreen.
      Nothing goes at the top right: the circles live there. */
  end: ReactNode;
}

/** Everything one does to the film, along its lower edge. */
export function Controls({
  playing,
  over,
  alone,
  covered,
  onToggle,
  time,
  turnTime,
  beside,
  seek,
  start,
  end,
}: ControlsProps) {
  const { layout, awake, side } = useStage();
  const finger = useMedia('(pointer: coarse)');
  const upright = layout === 'upright';
  // Large in the middle for a finger. A mouse finds it in the row, and has the whole film to press besides.
  const middle = layout !== 'wide' && (finger || upright) && !covered;
  const under = layout === 'tall' && !side; // there is black under the film: nothing has to lie on it
  const clock = time.split(/(?= \/ )/).map((part) => <span key={part}>{part}</span>);
  const clockBox = 'flex h-[1lh] min-w-min shrink-9999 flex-wrap overflow-hidden whitespace-pre';
  const label = toggleLabel({ playing, over: over ?? false, alone: alone ?? false });
  return (
    <>
      {middle && (
        <button
          type="button"
          aria-label={label}
          onClick={onToggle}
          className={cx(
            '-translate-1/2 absolute top-1/2 left-1/2 grid place-items-center rounded-full bg-film-shade text-on-film transition-[scale] duration-(--press) active:scale-95',
            upright ? 'size-14' : 'size-16',
          )}
        >
          {playing ? (
            <Pause size={28} fill="currentColor" aria-hidden />
          ) : over ? (
            <RotateCcw size={28} aria-hidden />
          ) : (
            <Play size={28} fill="currentColor" aria-hidden className="ml-1" />
          )}
        </button>
      )}
      <div
        className={cx(
          'absolute inset-x-0 flex [container-type:inline-size]',
          // Upright, the film's line lies just below these buttons, and wins wherever there is none.
          upright ? 'pointer-events-none! z-1 flex-col-reverse' : 'flex-col',
          under ? 'top-full pt-2' : 'bottom-0',
          layout === 'wide' && 'px-3 pb-1.5',
          layout === 'side' && 'pr-[max(12px,var(--cut-r))] pb-[max(4px,var(--safe-b))] pl-[max(12px,var(--cut-l))]',
          layout === 'tall' && 'px-3 pb-1',
        )}
      >
        <div className={cx(!awake && 'invisible')}>{seek}</div>
        <div
          className={cx(
            // The narrowest rows: once the film's length is gone, the buttons move closer together.
            'flex items-center [&>button[title]]:min-w-9 [&>button[title]]:shrink',
            upright ? 'mb-2 h-11 pr-1 pl-3' : 'h-12',
            // Only while they can be seen: a tap on a hidden button would press it.
            upright && awake && '*:pointer-events-auto',
          )}
        >
          {!middle && <FilmButton label={label} icon={playing ? Pause : over ? RotateCcw : Play} onClick={onToggle} />}
          {start}
          {/* One line high: where there is no room for the film's length, it falls into a second line that nobody sees. */}
          {turnTime ? (
            <button
              type="button"
              aria-label={`${time}. ${turnTime.label}`}
              onClick={turnTime.turn}
              className={cx(
                'words-on-film numbers flex h-11 min-w-min shrink-9999 items-center rounded-full text-small',
                !upright && 'px-2',
              )}
            >
              <span className={clockBox}>{clock}</span>
            </button>
          ) : (
            <span className={cx('words-on-film numbers pointer-events-none! text-small', clockBox, !upright && 'px-2')}>
              {clock}
            </span>
          )}
          {beside}
          <span className="pointer-events-none! flex-1" />
          {end}
        </div>
      </div>
    </>
  );
}
