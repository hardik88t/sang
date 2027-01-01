import { type Phrase, t } from '@sang/words';
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { cx, IconButton } from '@/ui';
import { type Side, useStage } from './stage.ts';

const NAMES: Record<Side, Phrase> = { chat: 'Chat', queue: 'Queue', people: 'People' };

/** Alone there is only the queue. */
export type SideParts = Partial<Record<Side, ReactNode>>;

/** One window beside or under the film at a time. The chat stays where it is while another one lies over it:
    what you were typing and where you were reading are still there. Which one is there is up to the buttons on the film
    and the room's name, so nothing here repeats them: the queue and the people have their name and a button to close
    them, and the chat, which has all of the height, only the button. */
export function SidePanel({ parts, queued, here }: { parts: SideParts; queued: number; here: number }) {
  const { layout, side, setSide } = useStage();
  const beside = layout === 'side' || layout === 'wide';
  const names = (Object.keys(NAMES) as Side[]).filter((name) => name in parts);
  // On an upright window the first part is always there, so it needs no head and nothing to close it with.
  const base = layout === 'upright' ? names[0] : 'chat';
  const over = useRef<HTMLDivElement>(null);
  const pulls = side !== null && side !== 'chat' && side !== base && !beside;
  useEffect(() => {
    if (!pulls) return;
    let stop: (() => void) | null = null;
    let isGone = false;
    void import('@/ui/gestures/pull-down.ts').then(({ pullDown }) => {
      if (!isGone && over.current) stop = pullDown(over.current, () => setSide(null));
    });
    return () => {
      isGone = true;
      stop?.();
    };
  }, [pulls, setSide]);
  const number: Record<Side, number> = { chat: 0, queue: queued, people: here };
  return (
    <>
      {side && side === base && (side !== 'chat' || beside) && <h2 className="sr-only">{t(NAMES[side])}</h2>}
      <div
        className={cx(
          'relative min-h-0 flex-1 flex-col',
          side === 'chat' ? 'flex' : 'hidden',
          // What its first lines leave free for what lies at its corner: closing it, and the help with a keyboard.
          layout === 'wide' && '[--chat-corner:40px]',
          layout === 'side' && '[--chat-corner:88px]',
        )}
      >
        {beside && (
          <span className="absolute top-1 right-1 z-10 rounded-full bg-bg/80">
            <IconButton label={t('Close, and make the film bigger')} icon={X} onClick={() => setSide(null)} />
          </span>
        )}
        {parts.chat}
      </div>
      {side && side !== 'chat' && (
        // A finger pulls it away: down under the film, and aside beside it (RoomFrame). So the browser only ever scrolls it.
        <div ref={over} className="flex min-h-0 flex-1 touch-pan-y flex-col">
          {side !== base && (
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
          )}
          <div
            key={side}
            className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-4 pb-[max(16px,var(--safe-b))] transition-[translate,opacity] duration-(--enter) ease-out starting:translate-y-6 starting:opacity-0"
          >
            {parts[side]}
          </div>
        </div>
      )}
    </>
  );
}
