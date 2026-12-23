// The Download button on a film: download, its progress (ring + percent, tap
// to pause, tap again to carry on), waiting (tap to cancel), failed (tap to try again) and saved. See lib/downloads.ts.
import type { MouseEvent } from 'react';
import { AlertCircle, CircleCheck, Clock, Download, Pause } from 'lucide-react';
import { cancelDownload, downloadsSupported, enqueueDownload, pauseDownload, useDownloads, type DownloadJob } from '@/lib/downloads';
import { cn } from '@/lib/utils';

/** Fills the box it's in, `size` px across. */
export function Ring({ pct, size, stroke = 2.5 }: { pct: number; size: number; stroke?: number }) {
  const r = size / 2 - 0.75 - stroke / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.3} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.03, Math.min(1, pct / 100)))}
        className="transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  );
}

/** The percentage inside a 24 px ring. Drawn, so it sits in the exact middle whatever its length. */
export function RingNumber({ pct }: { pct: number }) {
  const n = String(Math.round(pct));
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" className="relative" aria-hidden>
      <text x={12} y={12} textAnchor="middle" dominantBaseline="central" fill="currentColor" fontSize={n.length > 2 ? 7.5 : 9.5} fontWeight={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{n}</text>
    </svg>
  );
}

/**
 * variant "thumb": a round button over a thumbnail's top-right corner (the
 * thumbnail must be position: relative). variant "row": an icon button for a list row.
 * savedPct: how much of the film this device already has (Saved list), if any.
 */
export function DownloadButton({
  job,
  savedPct = 0,
  variant = 'thumb',
  className,
}: {
  job: DownloadJob | null;
  savedPct?: number;
  variant?: 'thumb' | 'row';
  className?: string;
}) {
  const { items } = useDownloads();
  if (!job) return null;
  const dl = items.get(job.movie);
  const supported = downloadsSupported();
  const saved = savedPct >= 100 || dl?.state === 'done';
  const busy = dl?.state === 'downloading' || dl?.state === 'queued';
  const paused = dl?.state === 'paused';
  const pct = dl?.state === 'downloading' || paused ? dl.pct : savedPct;

  const thumb = variant === 'thumb';
  const size = 32;
  const shell = thumb
    ? 'absolute right-2 top-2 z-10 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white backdrop-blur-sm transition-opacity'
    : 'sang-icon-btn relative !h-8 !w-8 text-muted-foreground';
  // On a pointer screen an idle button shows on hover; on touch it always shows.
  const quietUntilHover = thumb && !busy && !paused && !saved && dl?.state !== 'error' && !(savedPct > 0) ? 'md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100' : '';

  if (saved) {
    // Cards already say "✓ Downloaded" in their badge.
    if (thumb) return null;
    return (
      <span title="Downloaded: plays offline" className={cn(shell, 'cursor-default hover:!bg-transparent', className)}>
        <CircleCheck className="h-[18px] w-[18px] text-[var(--ok)]" />
        <span className="sr-only">Downloaded</span>
      </span>
    );
  }

  const stop = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  if (!supported) {
    return (
      <button
        type="button"
        disabled
        onClick={stop}
        title="Downloads work on Sang’s https address, not on localhost"
        aria-label="Download (not available here)"
        className={cn(shell, quietUntilHover, 'cursor-not-allowed opacity-50', className)}
      >
        <Download className="h-4 w-4" />
      </button>
    );
  }

  if (busy) {
    const waiting = dl?.state === 'queued';
    const label = waiting ? `Waiting to download “${job.title}”. Tap to cancel` : `Downloading “${job.title}”: ${pct}%. Tap to pause`;
    return (
      <button
        type="button"
        onClick={(e) => {
          stop(e);
          if (waiting) cancelDownload(job.movie);
          else pauseDownload(job.movie);
        }}
        title={label}
        aria-label={label}
        className={cn(shell, className)}
      >
        {waiting ? (
          <Clock className="h-4 w-4" />
        ) : (
          <>
            <Ring pct={pct} size={size} />
            <span className="relative text-[10px] font-semibold tabular-nums leading-none">{pct}</span>
          </>
        )}
      </button>
    );
  }

  const failed = dl?.state === 'error';
  const label = failed
    ? `${dl?.error || 'The download failed'}. Tap to try again`
    : paused
      ? `“${job.title}” is paused at ${pct}%. Tap to carry on`
    : savedPct > 0
      ? `Finish downloading “${job.title}” (${savedPct}% saved)`
      : `Download “${job.title}” to watch offline`;
  return (
    <button
      type="button"
      onClick={(e) => {
        stop(e);
        enqueueDownload(job);
      }}
      title={label}
      aria-label={label}
      className={cn(shell, quietUntilHover, className)}
    >
      {(paused || savedPct > 0) && !failed && <Ring pct={pct} size={size} />}
      {failed ? <AlertCircle className="relative h-4 w-4 text-[var(--warn)]" /> : paused ? <Pause className="relative h-3.5 w-3.5" fill="currentColor" /> : <Download className="relative h-4 w-4" />}
    </button>
  );
}
