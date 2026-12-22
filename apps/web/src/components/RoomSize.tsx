// How many people a room holds: a limit of its own, or none and only the
// site's counts (null).
import { Minus, Plus } from 'lucide-react';

/** What a new room starts with (the server gives it the same: NEW_ROOM_MAX in room.js). */
export const NEW_ROOM_MAX = 4;

export function RoomSizePicker({ value, onChange, most }: { value: number | null; onChange: (max: number | null) => void; most: number }) {
  const now = Math.min(value ?? most, most);
  const step = (to: number) => onChange(to >= most ? null : Math.max(2, to));
  const btn = 'grid h-9 w-9 place-items-center rounded-full bg-[var(--chip)] hover:bg-[var(--chip-hover)] cursor-pointer disabled:opacity-40 disabled:cursor-default';
  if (most <= 2) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl border border-border px-3.5 py-2.5">
      <span className="min-w-0 flex-1 text-sm font-medium">Most people</span>
      <button type="button" className={btn} aria-label="Fewer people" disabled={now <= 2} onClick={() => step(now - 1)}><Minus className="h-4 w-4" /></button>
      <output className="w-6 text-center text-sm font-medium tabular-nums">{now}</output>
      <button type="button" className={btn} aria-label="More people" disabled={now >= most} onClick={() => step(now + 1)}><Plus className="h-4 w-4" /></button>
    </div>
  );
}
