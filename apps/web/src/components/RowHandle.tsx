// The three lines at a row's right end: drag them to move the row.
import { Menu } from 'lucide-react';
import type { RowHandle as Handle } from '@/lib/useRowDrag';

export function RowHandle({ name, index, on }: { name: string; index: number; on: Handle }) {
  return (
    <span
      role="button"
      tabIndex={0}
      data-row-handle
      data-no-pull
      aria-label={`Move ${name}: drag, or press the up and down arrows`}
      title="Drag to move"
      onPointerDown={(e) => on.down(e, index)}
      onPointerMove={on.move}
      onPointerUp={on.up}
      onPointerCancel={on.cancel}
      onKeyDown={(e) => on.key(e, index)}
      onClick={(e) => e.stopPropagation()}
      className="grid h-full min-h-[44px] w-[44px] shrink-0 cursor-grab touch-none select-none place-items-center text-muted-foreground active:cursor-grabbing"
    >
      <Menu className="h-5 w-5" />
    </span>
  );
}
