// A 16:9 cover in Home's card style (.sang-thumb): one picture, or for a
// folder a grid of its first pictures, or a quiet graphic when there are none.
import { useState, type ReactNode } from 'react';
import { FolderOpen, Link2, Youtube, Cloud, Film, Users } from 'lucide-react';
import { nameHue } from '@sang/core';
import { cn } from '@/lib/utils';

export type CoverIcon = 'folder' | 'link' | 'youtube' | 'drive' | 'film' | 'room';

const ICONS = { folder: FolderOpen, link: Link2, youtube: Youtube, drive: Cloud, film: Film, room: Users } as const;

function Tile({ src, className }: { src: string; className?: string }) {
  const [err, setErr] = useState(false);
  if (err) return <span className={cn('block bg-black/25', className)} />;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setErr(true)}
      className={cn('block h-full w-full object-cover', className)}
    />
  );
}

export function CoverThumb({
  srcs,
  name,
  icon = 'film',
  badge,
  pct,
  overlay,
  small,
  className,
}: {
  srcs: string[];
  name: string;
  icon?: CoverIcon;
  badge?: string;
  pct?: number;
  overlay?: ReactNode;
  /** A row's little picture: a smaller graphic. */
  small?: boolean;
  className?: string;
}) {
  const Icon = ICONS[icon];
  const pics = srcs.slice(0, 4);
  return (
    <div className={cn('sang-thumb', className)} style={{ ['--h' as string]: nameHue(name) }}>
      {/* Under the pictures (and alone when there are none): the graphic. */}
      <span className="absolute inset-0 grid place-items-center select-none" aria-hidden>
        <span
          className={cn(
            'relative grid place-items-center bg-white/12 text-white/90 ring-1 ring-inset ring-white/15 backdrop-blur-sm',
            small ? 'h-8 w-8 rounded-lg' : 'h-14 w-14 rounded-2xl',
          )}
        >
          {icon === 'folder' && !small && <span className="absolute -top-1.5 left-2 right-2 h-3 rounded-t-lg bg-white/10" />}
          <Icon className={small ? 'h-4 w-4' : 'h-7 w-7'} />
        </span>
      </span>
      {pics.length === 1 && <Tile src={pics[0]!} className="absolute inset-0 transition-transform duration-200 group-hover:scale-[1.03]" />}
      {pics.length === 2 && (
        <div className="absolute inset-0 grid grid-cols-2 gap-px bg-black/40">
          {pics.map((s) => <Tile key={s} src={s} />)}
        </div>
      )}
      {pics.length === 3 && (
        <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 gap-px bg-black/40">
          <Tile src={pics[0]!} className="row-span-2" />
          <Tile src={pics[1]!} />
          <Tile src={pics[2]!} />
        </div>
      )}
      {pics.length === 4 && (
        <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 gap-px bg-black/40">
          {pics.map((s) => <Tile key={s} src={s} />)}
        </div>
      )}
      {badge && (
        <span className={cn('absolute flex items-center gap-1 rounded bg-black/80 font-medium tabular-nums text-white', small ? 'bottom-1 right-1 px-1 text-[11px] leading-[17px]' : 'bottom-2 right-2 px-1.5 py-0.5 text-xs leading-[18px]')}>
          {icon === 'folder' && <FolderOpen className="h-3.5 w-3.5" />}
          {badge}
        </span>
      )}
      {pct && pct > 0 ? (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/35">
          <div className="h-full bg-[var(--bar)]" style={{ width: `${Math.min(100, Math.max(3, pct * 100))}%` }} />
        </div>
      ) : null}
      {overlay}
    </div>
  );
}
