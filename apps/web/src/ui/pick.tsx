import { t } from '@sang/words';
import { Check, X } from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Button, type Icon, IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { useBackLayer } from './gestures/back-layer.ts';
import { useSteady } from './steady.ts';

export interface Picking {
  on: boolean;
  ids: ReadonlySet<string>;
  /** For the rows, of which there can be hundreds. When it ends they follow a moment later, after what was tapped. */
  rows: { on: boolean; has: (id: string) => boolean };
  /** Picks one, or takes it off. `upTo`: all between the last one and this. */
  pick: (id: string, upTo?: boolean) => void;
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
  const last = useRef('');
  const pick = useSteady((id: string, upTo = false) => {
    const [from, to] = [inList.indexOf(last.current), inList.indexOf(id)].sort((a, b) => a - b);
    last.current = id;
    setPicked((was) => {
      const next = new Set(was);
      if (upTo && from !== undefined && from >= 0) for (const one of inList.slice(from, Number(to) + 1)) next.add(one);
      else if (!next.delete(id)) next.add(id);
      return next;
    });
  });
  const stop = useCallback(() => setPicked(null), []);
  useBackLayer(picked !== null, stop);
  useEffect(() => {
    if (!picked) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && stop();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [picked, stop]);
  const late = useDeferredValue(picked);
  const drawn = picked ?? late;
  return {
    on: picked !== null,
    ids,
    rows: { on: drawn !== null, has: (id) => Boolean(drawn?.has(id)) },
    pick,
    all: () => setPicked(new Set(inList)),
    stop,
  };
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
      aria-label={t('With the picked videos')}
      data-picking
      className="fixed inset-x-0 bottom-0 z-35 border-line border-t bg-surface pb-(--safe-b) shadow-float side:bottom-6 side:left-[calc(var(--side-w)+var(--edge-l))] side:w-fit side:rounded-full side:border side:px-2 side:pb-0"
    >
      <div className="flex flex-col side:flex-row side:items-center side:gap-1">
        <div className="flex h-12 items-center gap-1 pr-[calc(4px+var(--safe-r))] pl-(--edge-l) side:h-11 side:pr-1 side:pl-3">
          <output className="numbers flex-1 font-semibold text-label side:mr-2">
            {t('{n} picked', { n })}
            {n === 1 && (
              <span className="ml-2 font-normal text-muted text-small side:hidden">
                {t('Hold another for all between')}
              </span>
            )}
          </output>
          <Button small look="quiet" onClick={picking.all}>
            {t('All')}
          </Button>
          <IconButton label={t('Stop picking')} icon={X} onClick={picking.stop} className="side:order-last" />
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
