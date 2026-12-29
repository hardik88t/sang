import { Check, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, type Icon, IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { useBackLayer } from './gestures/back-layer.ts';

export interface Picking {
  on: boolean;
  ids: ReadonlySet<string>;
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  all: () => void;
  stop: () => void;
}

/** What can be done with all that's picked. */
export type Many = 'watched' | 'playlist' | 'download' | 'remove';

/** Picking many in a list. Only what is still in the list counts, so a change made on another
    device can never make this act on the wrong ones. */
export function usePicking(inList: readonly string[]): Picking {
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const ids = useMemo(() => new Set(inList.filter((id) => picked?.has(id))), [inList, picked]);
  const toggle = useCallback((id: string) => {
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const stop = useCallback(() => setPicked(null), []);
  useBackLayer(picked !== null, stop);
  useEffect(() => {
    if (!picked) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && stop();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [picked, stop]);
  return { on: picked !== null, ids, has: (id) => ids.has(id), toggle, all: () => setPicked(new Set(inList)), stop };
}

export const Tick = ({ on }: { on: boolean }) => (
  <span
    aria-hidden
    className={cx(
      'grid size-6 shrink-0 place-items-center rounded-full border-2',
      on ? 'border-accent-text bg-accent text-on-accent' : 'border-edge',
    )}
  >
    {on && <Check size={16} strokeWidth={3} />}
  </span>
);

/** Takes the place of the bar at the bottom of a phone; floats under the list on a laptop. */
export function PickBar({
  picking,
  actions,
}: {
  picking: Picking;
  actions: ReadonlyArray<{ label: string; icon: Icon; danger?: boolean; onClick: () => void }>;
}) {
  if (!picking.on) return null;
  const n = picking.ids.size;
  return (
    <div
      role="toolbar"
      aria-label="With the picked videos"
      data-picking
      className="fixed inset-x-0 bottom-0 z-35 border-line border-t bg-surface pb-(--safe-b) shadow-float side:bottom-6 side:left-[calc(var(--side-w)+var(--edge-x))] side:w-fit side:rounded-full side:border side:px-2 side:pb-0"
    >
      <div className="flex flex-col side:flex-row side:items-center side:gap-1">
        <div className="flex h-12 items-center gap-1 pr-1 pl-(--edge-x) side:h-11 side:pl-3">
          <output className="numbers flex-1 font-semibold text-label side:mr-2">{n} picked</output>
          <Button small look="quiet" onClick={picking.all}>
            All
          </Button>
          <IconButton label="Stop picking" icon={X} onClick={picking.stop} className="side:order-last" />
        </div>
        <div className="flex border-line border-t side:border-0">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              disabled={!n}
              onClick={a.onClick}
              className={cx(
                'flex h-14 flex-1 flex-col items-center justify-center gap-0.5 font-semibold text-micro -outline-offset-4 active:bg-raised disabled:opacity-45 side:h-11 side:flex-none side:flex-row side:gap-2 side:rounded-full side:px-4 side:text-label mouse:hover:bg-raised',
                a.danger && 'text-bad',
              )}
            >
              <a.icon size={20} aria-hidden />
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
