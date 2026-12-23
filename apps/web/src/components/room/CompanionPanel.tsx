// What a companion device shows where the film would be: the film is playing on
// your other device, and here you still have chat, reactions and the call. Play,
// pause and a seek bar work the room, like any device's.
import { useEffect, useState } from 'react';
import { Monitor, Pause, Play } from 'lucide-react';
import { formatClock } from '@sang/core';
import { Button } from '@/components/ui/button';

export function CompanionPanel({ title, playing, length, clock, onToggle, onSeek, onPlayHere }: {
  title: string;
  /** The room is playing (not paused). */
  playing: boolean;
  /** How long the film is, once a device that plays it has said. */
  length: number | null;
  /** Where the film is now, by the room clock. */
  clock: () => number;
  onToggle: () => void;
  onSeek: (secs: number) => void;
  onPlayHere: () => void;
}) {
  const [pos, setPos] = useState(clock);
  const [drag, setDrag] = useState<number | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => setPos(clock()), 500);
    setPos(clock());
    return () => window.clearInterval(t);
  }, [clock]);
  const shown = drag ?? (length ? Math.min(length, pos) : pos);
  const commit = () => {
    if (drag !== null) onSeek(drag);
    setDrag(null);
  };
  return (
    <div
      data-companion-panel
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[var(--raised)] px-6 text-center text-foreground"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Monitor className="h-8 w-8 text-muted-foreground" aria-hidden />
      <div className="min-w-0 max-w-full">
        <div className="truncate text-[15px] font-medium">{title}</div>
        <div className="text-[13px] text-muted-foreground">Playing on your other device</div>
      </div>
      <div className="flex w-full max-w-xs items-center gap-3">
        <button
          type="button"
          onClick={onToggle}
          aria-label={playing ? 'Pause' : 'Play'}
          className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--chip)] hover:bg-[var(--chip-hover)]"
        >
          {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
        </button>
        <div className="min-w-0 flex-1">
          {length ? (
            <input
              type="range"
              aria-label="Seek"
              min={0}
              max={length}
              step={1}
              value={shown}
              onChange={(e) => setDrag(Number(e.target.value))}
              onPointerUp={commit}
              onKeyUp={commit}
              onBlur={commit}
              className="w-full"
            />
          ) : (
            <div className="h-1 rounded-full bg-[var(--chip)]" aria-hidden />
          )}
          <div className="mt-1 flex justify-between text-[12px] tabular-nums text-muted-foreground">
            <span>{formatClock(shown)}</span>
            <span>{length ? formatClock(length) : ''}</span>
          </div>
        </div>
      </div>
      <Button variant="secondary" onClick={onPlayHere}>Play the film on this device</Button>
    </div>
  );
}
