import { type Phrase, t } from '@sang/words';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, IconButton } from '@/ui';
import { type Side, useStage } from './stage.ts';

const NAMES: Record<Side, Phrase> = { chat: 'Chat', queue: 'Queue', people: 'People' };

/** Alone there is only the queue. */
export type SideParts = Partial<Record<Side, ReactNode>>;

/** One window beside or under the film at a time. The chat stays where it is while another one lies over it:
    what you were typing and where you were reading are still there. */
export function SidePanel({ parts, queued, here }: { parts: SideParts; queued: number; here: number }) {
  const { layout, side, setSide } = useStage();
  const upright = layout === 'upright' || layout === 'tall';
  const names = (Object.keys(NAMES) as Side[]).filter((name) => name in parts);
  // On an upright window the first part is always there, so it needs no head and nothing to close it with.
  const base = layout === 'upright' ? names[0] : 'chat';
  const number: Record<Side, number> = { chat: 0, queue: queued, people: here };
  return (
    <>
      {side && side === base && side !== 'chat' && <h2 className="sr-only">{t(NAMES[side])}</h2>}
      {upright || names.length === 1 ? (
        side &&
        side !== base && (
          <div className="flex h-12 shrink-0 items-center gap-2 pr-1 pl-4">
            <h2 className="flex-1 font-voice text-heading">
              {t(NAMES[side])} <span className="numbers font-sans text-label text-muted">{number[side] || ''}</span>
            </h2>
            <IconButton
              label={t('Close {name}', { name: t(NAMES[side]).toLowerCase() })}
              icon={X}
              onClick={() => setSide(null)}
            />
          </div>
        )
      ) : (
        <div className="flex h-14 shrink-0 items-center border-line border-b pr-1.5 pl-2">
          <div className="flex min-w-0 flex-1">
            {names.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={side === name}
                onClick={() => setSide(name)}
                className={cx(
                  'relative h-14 font-semibold text-label',
                  layout === 'side' ? 'px-1.5 after:inset-x-1.5' : 'px-3 after:inset-x-3',
                  side === name
                    ? 'text-text after:absolute after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent'
                    : 'text-muted mouse:hover:text-text',
                )}
              >
                {t(NAMES[name])}
                {number[name] > 0 && <span className="numbers ml-1.5 text-muted text-small">{number[name]}</span>}
              </button>
            ))}
          </div>
          <IconButton label={t('Close, and make the film bigger')} icon={X} onClick={() => setSide(null)} />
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
