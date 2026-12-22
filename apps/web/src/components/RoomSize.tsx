// How many people a room holds. Couple mode is a room of two; otherwise it has
// a limit of its own, or none and only the site's counts (null).
import { Minus, Plus } from 'lucide-react';
import { Switch } from '@/components/ui/primitives';

export function RoomSizePicker({ value, onChange, most }: { value: number | null; onChange: (max: number | null) => void; most: number }) {
  const now = Math.min(value ?? most, most);
  const step = (to: number) => onChange(to >= most ? null : Math.max(3, to));
  const btn = 'grid h-9 w-9 place-items-center rounded-full bg-[var(--chip)] hover:bg-[var(--chip-hover)] cursor-pointer disabled:opacity-40 disabled:cursor-default';
  return (
    <div className="divide-y divide-border/60 rounded-xl border border-border">
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <span className="min-w-0 flex-1">
          <b className="block text-sm font-medium">Couple mode</b>
          <small className="block text-xs text-muted-foreground">Just the two of you: nobody else can come in</small>
        </span>
        <Switch checked={value === 2} onCheckedChange={(on) => onChange(on ? 2 : null)} aria-label="Couple mode" />
      </div>
      {value !== 2 && most > 3 && (
        <div className="flex items-center gap-2 px-3.5 py-2.5">
          <span className="min-w-0 flex-1 text-sm font-medium">Most people</span>
          <button type="button" className={btn} aria-label="Fewer people" disabled={now <= 3} onClick={() => step(now - 1)}><Minus className="h-4 w-4" /></button>
          <output className="w-6 text-center text-sm font-medium tabular-nums">{now}</output>
          <button type="button" className={btn} aria-label="More people" disabled={now >= most} onClick={() => step(now + 1)}><Plus className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}
