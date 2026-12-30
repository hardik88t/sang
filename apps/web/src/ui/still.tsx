import { t } from '@sang/words';
import { Check, CircleArrowDown } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cx } from './cx.ts';
import { clock, hue } from './words.ts';

export interface StillProps {
  title: string;
  src?: string | null;
  /** Seconds. */
  length?: number | null;
  /** How far, 0 to 1. */
  progress?: number;
  watched?: boolean;
  /** It's on this device, and plays without internet. */
  here?: boolean | undefined;
  /** Load at once: pictures seen first. The rest wait until they're near. */
  eager?: boolean;
  /** Hide the title drawn on a film with no picture (when the title is right beside a small one). */
  bare?: boolean;
  /** At the start of a row, tiny beside a line of text, or filling the box it is in. As wide as its place if left out. */
  size?: 'row' | 'tiny' | 'fill';
  className?: string;
  children?: ReactNode;
}

const SIZE = {
  full: 'aspect-video rounded-film',
  // Smaller where the words beside it would have no room.
  row: 'aspect-video w-[min(28vw,112px)] shrink-0 rounded-field tablet:w-36',
  tiny: 'aspect-video w-18 shrink-0 rounded-chip',
  fill: 'size-full',
};

/** A film's picture, 16:9. With no picture, or one that fails, its title on its own colour. */
export function Still(props: StillProps) {
  const { title, src, length, progress = 0, watched, here, eager, bare, size = 'full', className, children } = props;
  const [broken, setBroken] = useState<string | null>(null);
  const has = src && broken !== src;
  const h = hue(title);
  return (
    <div
      data-on-film
      className={cx('relative block overflow-hidden bg-raised', SIZE[size], className)}
      style={has ? undefined : { background: `linear-gradient(150deg, hsl(${h} 32% 30%), hsl(${h + 24} 38% 15%))` }}
    >
      {has ? (
        <img
          src={src}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : undefined}
          decoding="async"
          draggable={false}
          onError={() => setBroken(src)}
          className={cx('absolute inset-0 size-full object-cover', watched && 'opacity-50')}
        />
      ) : (
        !bare && (
          <span
            aria-hidden
            className={cx(
              'absolute inset-x-0 bottom-0 overflow-hidden p-3 font-voice text-heading text-white [container-type:size]',
              watched ? 'top-7' : 'top-0', // under the badge
            )}
          >
            {/* Whole lines only, however small the picture is. */}
            <span className="line-clamp-1 [@container_(min-height:48px)]:line-clamp-2 [@container_(min-height:72px)]:line-clamp-3">
              {title}
            </span>
          </span>
        )
      )}
      {watched && (
        <span className="absolute top-2 left-2 flex h-6 items-center gap-1 rounded-chip bg-film-shade px-1.5 font-semibold text-micro text-on-film">
          <Check size={14} aria-hidden /> {t('Watched')}
        </span>
      )}
      {length || here ? (
        <span className="numbers absolute right-2 bottom-2 flex items-center gap-1 rounded-chip bg-film-shade px-1.5 py-0.5 font-semibold text-micro text-on-film">
          {here && <CircleArrowDown size={14} role="img" aria-label={t('On this device')} />}
          {length ? clock(length) : null}
        </span>
      ) : null}
      {children}
      {progress > 0 && !watched && (
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-track">
          <span
            className="block h-full bg-accent"
            style={{ width: `${Math.min(100, Math.max(3, progress * 100))}%` }}
          />
        </span>
      )}
    </div>
  );
}
