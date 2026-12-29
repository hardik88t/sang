import { Check } from 'lucide-react';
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
  /** Load at once: pictures seen first. The rest wait until they're near. */
  eager?: boolean;
  /** Hide the title drawn on a film with no picture (when the title is right beside a small one). */
  bare?: boolean;
  className?: string;
  children?: ReactNode;
}

/** A film's picture, 16:9. With no picture, or one that fails, its title on its own colour. */
export function Still({ title, src, length, progress = 0, watched, eager, bare, className, children }: StillProps) {
  const [broken, setBroken] = useState<string | null>(null);
  const has = src && broken !== src;
  const h = hue(title);
  return (
    <div
      data-on-film
      className={cx('relative block aspect-video overflow-hidden rounded-film bg-raised', className)}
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
          <span aria-hidden className="absolute inset-0 line-clamp-3 p-3 font-voice text-heading text-white">
            {title}
          </span>
        )
      )}
      {watched && (
        <span className="absolute top-2 left-2 flex h-6 items-center gap-1 rounded-chip bg-film-shade px-1.5 font-semibold text-micro text-on-film">
          <Check size={14} aria-hidden /> Watched
        </span>
      )}
      {length ? (
        <span className="numbers absolute right-2 bottom-2 rounded-chip bg-film-shade px-1.5 py-0.5 font-semibold text-micro text-on-film">
          {clock(length)}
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
