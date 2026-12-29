import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, IconButton } from '@/ui';
import { type Side, useStage } from './stage.ts';

const NAMES: Record<Side, string> = { chat: 'Chat', queue: 'Queue', people: 'People' };

/** One window beside or under the film at a time. The chat stays where it is while another one lies over it:
    what you were typing and where you were reading are still there. */
export function SidePanel({ parts, queued, here }: { parts: Record<Side, ReactNode>; queued: number; here: number }) {
  const { layout, side, setSide } = useStage();
  const upright = layout === 'upright' || layout === 'tall';
  const number: Record<Side, number> = { chat: 0, queue: queued, people: here };
  return (
    <>
      {upright ? (
        side &&
        side !== 'chat' && (
          <div className="flex h-12 shrink-0 items-center gap-2 pr-1 pl-4">
            <h2 className="flex-1 font-voice text-heading">
              {NAMES[side]} <span className="numbers font-sans text-label text-muted">{number[side] || ''}</span>
            </h2>
            <IconButton label={`Close ${NAMES[side].toLowerCase()}`} icon={X} onClick={() => setSide(null)} />
          </div>
        )
      ) : (
        <div className="flex h-14 shrink-0 items-center border-line border-b pr-1.5 pl-2">
          <div className="flex min-w-0 flex-1">
            {(Object.keys(NAMES) as Side[]).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={side === name}
                onClick={() => setSide(name)}
                className={cx(
                  'relative h-14 px-3 font-semibold text-label',
                  side === name
                    ? 'text-text after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent'
                    : 'text-muted mouse:hover:text-text',
                )}
              >
                {NAMES[name]}
                {number[name] > 0 && <span className="numbers ml-1.5 text-muted text-small">{number[name]}</span>}
              </button>
            ))}
          </div>
          <IconButton label="Close, and make the film bigger" icon={X} onClick={() => setSide(null)} />
        </div>
      )}
      <div className={cx('min-h-0 flex-1 flex-col', side === 'chat' ? 'flex' : 'hidden')}>{parts.chat}</div>
      {side && side !== 'chat' && (
        <div
          key={side}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(16px,var(--safe-b))] transition-[translate,opacity] duration-(--enter) ease-out starting:translate-y-6 starting:opacity-0"
        >
          {parts[side]}
        </div>
      )}
    </>
  );
}
