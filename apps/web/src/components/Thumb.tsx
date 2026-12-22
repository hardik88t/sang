// A card's picture (or the name's first letter), with its badge and progress.
import { useState, type ReactNode } from 'react';
import { Users } from 'lucide-react';
import { nameHue } from '@sang/core';

export function Thumb({
  src,
  name,
  badge,
  live,
  pct,
  overlay,
}: {
  src?: string | null;
  name: string;
  badge?: string;
  live?: boolean;
  pct?: number;
  overlay?: ReactNode;
}) {
  const [imgErr, setImgErr] = useState(false);
  const h = nameHue(name);
  const initial = [...(name || '?').trim()][0] || '?';

  return (
    <div className="sang-thumb" style={{ ['--h' as string]: h }}>
      <span className="absolute inset-0 grid place-items-center text-[clamp(30px,5vw,52px)] font-bold uppercase text-white/85 select-none">
        {initial}
      </span>
      {src && !imgErr && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setImgErr(true)}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      )}
      {badge && (
        <span
          className={`absolute bottom-2 right-2 flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium leading-[18px] tabular-nums text-white ${
            live ? 'bg-[var(--live)] uppercase tracking-wide' : 'bg-black/80'
          }`}
        >
          {live && <Users className="h-3.5 w-3.5" />}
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

export function CardSkeletonGrid() {
  return (
    <div className="sang-grid">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="space-y-3 animate-pulse">
          <div className="aspect-video rounded-[12px] max-[520px]:rounded-none bg-[var(--chip)]" />
          <div className="flex gap-3 px-3 sm:px-0">
            <div className="h-9 w-9 shrink-0 rounded-full bg-[var(--chip)]" />
            <div className="flex-1 space-y-2 py-0.5">
              <div className="h-4 w-3/4 rounded bg-[var(--chip)]" />
              <div className="h-3 w-1/2 rounded bg-[var(--chip)]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
