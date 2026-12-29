import { Pause, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, type Icon, IconButton } from '@/ui';
import { useStage } from './stage.ts';

/** A button on the film. `on`: what it opens is open, or what it turns on is on. */
export function FilmButton({
  label,
  icon,
  on,
  onClick,
  dot,
  className,
}: {
  label: string;
  icon: Icon;
  on?: boolean;
  onClick: () => void;
  dot?: ReactNode;
  className?: string;
}) {
  return (
    <IconButton
      label={label}
      icon={icon}
      aria-pressed={on}
      onClick={onClick}
      dot={dot}
      className={cx('text-on-film mouse:hover:bg-white/15 active:bg-white/15', on && 'bg-white/25', className)}
    />
  );
}

/** Something new behind a button: a message while the chat is away. */
export const NewDot = () => <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-live" />;

export interface ControlsProps {
  playing: boolean;
  onToggle: () => void;
  /** "0:42 / 1:52:10" */
  time: string;
  /** The line to seek on. On an upright phone it lies on the film's lower edge, from side to side. */
  seek: ReactNode;
  /** After play on a laptop: the volume. */
  start?: ReactNode;
  /** At the end, in this order: call, queue, chat, settings, lock, small window, fullscreen.
      Nothing goes at the top right: the circles live there. */
  end: ReactNode;
}

/** Everything one does to the film, along its lower edge. */
export function Controls({ playing, onToggle, time, seek, start, end }: ControlsProps) {
  const { layout, awake, side } = useStage();
  const upright = layout === 'upright';
  const under = layout === 'tall' && !side; // there is black under the film: nothing has to lie on it
  const label = playing ? 'Pause for everyone' : 'Play for everyone';
  return (
    <>
      {layout !== 'wide' && (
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
          ) : (
            <Play size={28} fill="currentColor" aria-hidden className="ml-1" />
          )}
        </button>
      )}
      <div
        className={cx(
          'absolute inset-x-0 flex flex-col',
          under ? 'top-full pt-2' : 'bottom-0',
          layout === 'wide' && 'px-3 pb-1.5',
          layout === 'side' &&
            'pr-[max(12px,env(safe-area-inset-right))] pb-[max(4px,var(--safe-b))] pl-[max(12px,env(safe-area-inset-left))]',
          upright && 'flex-col-reverse',
          layout === 'tall' && 'px-3 pb-1',
        )}
      >
        <div className={cx(!awake && 'invisible')}>{seek}</div>
        <div className={cx('flex h-12 items-center', upright && 'h-11 pr-1 pl-3')}>
          {layout === 'wide' && <FilmButton label={label} icon={playing ? Pause : Play} onClick={onToggle} />}
          {start}
          <span className={cx('words-on-film numbers min-w-0 truncate text-small', !upright && 'px-2')}>{time}</span>
          <span className="flex-1" />
          {end}
        </div>
      </div>
    </>
  );
}
