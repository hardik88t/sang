// What you have watched of a video, drawn over its picture: a bar while you are
// part way, a check and a dimmed picture once it counts as watched (lib/watched.ts).
import { Check } from 'lucide-react';
import { isWatched } from '@/lib/watched';

export function WatchMark({ pct, small }: { pct?: number; small?: boolean }) {
  if (!pct || pct <= 0) return null;
  if (isWatched(pct)) {
    return (
      <>
        <span className="pointer-events-none absolute inset-0 bg-black/40" aria-hidden />
        <span className={`absolute flex items-center gap-1 rounded bg-black/80 font-medium text-white ${small ? 'left-1 top-1 px-1 text-[11px] leading-[17px]' : 'left-2 top-2 px-1.5 py-0.5 text-xs leading-[18px]'}`}>
          <Check className={small ? 'h-3 w-3' : 'h-3.5 w-3.5'} /> Watched
        </span>
      </>
    );
  }
  return (
    <div className="absolute inset-x-0 bottom-0 h-1 bg-white/35">
      <div className="h-full bg-[var(--bar)]" style={{ width: `${Math.min(100, Math.max(3, pct * 100))}%` }} />
    </div>
  );
}
