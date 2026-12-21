// The Download button on a film: download, its progress (ring + percent, tap
// to cancel), waiting, failed (tap to try again) and saved. See lib/downloads.ts.
import type { MouseEvent } from 'react';
import { AlertCircle, CircleCheck, Clock, Download } from 'lucide-react';
import { cancelDownload, downloadsSupported, enqueueDownload, useDownloads, type DownloadJob } from '@/lib/downloads';
import { cn } from '@/lib/utils';

function Ring({ pct, size }: { pct: number; size: number }) {
  const r = size / 2 - 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.3} strokeWidth={2.5} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.03, Math.min(1, pct / 100)))}
        className="transition-[stroke-dashoffset] duration-300"
      />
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
  const pct = dl?.state === 'downloading' ? dl.pct : savedPct;

  const thumb = variant === 'thumb';
  const size = 32;
  const shell = thumb
    ? 'absolute right-2 top-2 z-10 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white backdrop-blur-sm transition-opacity'
    : 'sang-icon-btn relative !h-8 !w-8 text-muted-foreground';
  // On a pointer screen an idle button shows on hover; on touch it always shows.
  const quietUntilHover = thumb && !busy && !saved && dl?.state !== 'error' && !(savedPct > 0) ? 'md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100' : '';

  if (saved) {
    // Cards already say "✓ Saved" in their badge.
    if (thumb) return null;
    return (
      <span title="Saved on this device: plays offline" className={cn(shell, 'cursor-default hover:!bg-transparent', className)}>
        <CircleCheck className="h-[18px] w-[18px] text-[var(--ok)]" />
        <span className="sr-only">Saved on this device</span>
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
    const label = waiting ? `Waiting to download “${job.title}”. Tap to cancel` : `Downloading “${job.title}”: ${pct}%. Tap to cancel`;
    return (
      <button
        type="button"
        onClick={(e) => {
          stop(e);
          cancelDownload(job.movie);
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
      {savedPct > 0 && !failed && <Ring pct={savedPct} size={size} />}
      {failed ? <AlertCircle className="relative h-4 w-4 text-[var(--warn)]" /> : <Download className="relative h-4 w-4" />}
    </button>
  );
}
