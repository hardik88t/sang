import { Dialog } from '@base-ui/react/dialog';
import { Drawer } from '@base-ui/react/drawer';
import { t } from '@sang/words';
import { ArrowLeft, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useState } from 'react';
import { IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { useBackLayer } from './gestures/back-layer.ts';
import { useWide } from './media.ts';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** One line under the title. */
  note?: ReactNode;
  /** A step inside the sheet (a choice of its own): shows an arrow, and the phone's Back takes it too. */
  onBack?: () => void;
  /** Stays in sight under a long sheet: the one or two buttons that finish it. */
  actions?: ReactNode;
  /** Always as tall as it may be, so a list that loads or filters doesn't make it jump. */
  tall?: boolean;
  /** Pictures side by side: it takes the width there is, and the height of a phone on its side. */
  broad?: boolean;
  /** For what changes the picture behind it: nothing is darkened, and a laptop shows it above this button. */
  by?: RefObject<HTMLElement | null>;
  /** The box they opened it for. It has the cursor at once, and a phone shows its keys. */
  first?: RefObject<HTMLElement | null> | undefined;
  children?: ReactNode;
}

const BACK =
  'fixed inset-0 z-40 bg-scrim transition-opacity duration-(--enter) data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--leave)';
const FACE = 'bg-surface text-text shadow-float outline-none flex flex-col overflow-hidden';

/** Above the button, its right edge on the button's, inside the window. */
function useAbove(button: RefObject<HTMLElement | null> | undefined, open: boolean): CSSProperties | undefined {
  const [at, setAt] = useState<CSSProperties>();
  useLayoutEffect(() => {
    if (!open || !button) return undefined;
    const look = () => {
      const box = button.current?.getBoundingClientRect();
      if (!box?.width) return setAt(undefined);
      const bottom = innerHeight - box.top + 8;
      setAt({ right: Math.max(8, innerWidth - box.right), bottom, maxHeight: innerHeight - bottom - 8 });
    };
    look();
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, [button, open]);
  return at;
}

/** From the bottom of a phone, pulled down to close; a window in the middle of anything wider.
    Focus goes in, stays in and comes back. Escape closes the top one only. */
export function Sheet({ open, onClose, title, note, onBack, actions, tall, broad, by, first, children }: SheetProps) {
  const wide = useWide();
  const above = useAbove(by, open && wide);
  useBackLayer(open, onClose);
  useBackLayer(open && Boolean(onBack), () => onBack?.());
  const change = (next: boolean) => {
    if (!next) onClose();
  };
  const inside = (Title: typeof Dialog.Title, Note: typeof Dialog.Description) => (
    <>
      <header className="flex shrink-0 items-start gap-3 pt-2 pr-2 pb-3 pl-5 side:pt-4 side:pr-3">
        {onBack && <IconButton label={t('Back')} icon={ArrowLeft} onClick={onBack} className="-ml-3" />}
        <div className="min-w-0 flex-1 pt-1.5">
          <Title className="font-voice text-title">{title}</Title>
          {note && <Note className="mt-1 text-label text-muted">{note}</Note>}
        </div>
        <IconButton label={t('Close')} icon={X} onClick={onClose} />
      </header>
      {/* `relative`: a choice's hidden box stays in what scrolls. Else touching one far down moves the whole sheet out of sight. */}
      <div data-sheet className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
        {children}
      </div>
      {actions && (
        <footer className="flex shrink-0 gap-3 border-line border-t px-5 py-3 *:flex-1 side:justify-end side:*:flex-none">
          {actions}
        </footer>
      )}
    </>
  );
  if (wide) {
    return (
      <Dialog.Root open={open} onOpenChange={change}>
        <Dialog.Portal>
          {!by && <Dialog.Backdrop className={BACK} />}
          <Dialog.Popup
            initialFocus={first}
            style={above}
            className={cx(
              FACE,
              'fixed z-40 rounded-sheet',
              above ? 'w-90 origin-bottom-right' : '-translate-x-1/2 -translate-y-1/2 top-1/2 left-1/2',
              !above &&
                (broad
                  ? 'w-[min(860px,calc(100vw-16px-2*max(var(--safe-l),var(--safe-r))))]'
                  : 'w-[min(560px,calc(100vw-48px))]'),
              'transition-[opacity,scale] duration-(--enter) ease-out data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--leave)',
              tall ? 'h-[min(720px,86dvh)]' : !above && (broad ? 'max-h-[calc(100dvh-16px)]' : 'max-h-[86dvh]'),
            )}
          >
            {inside(Dialog.Title, Dialog.Description)}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  return (
    <Drawer.Root open={open} onOpenChange={change} swipeDirection="down">
      <Drawer.Portal>
        {!by && (
          <Drawer.Backdrop
            className={cx(BACK, 'opacity-[calc(1-var(--drawer-swipe-progress,0))] data-swiping:duration-0')}
          />
        )}
        <Drawer.Viewport className="fixed inset-0 z-40 flex items-end">
          <Drawer.Popup
            initialFocus={first}
            className={cx(
              FACE,
              'w-full rounded-t-sheet pr-(--safe-r) pb-(--safe-b) pl-(--safe-l) [transform:translateY(var(--drawer-swipe-movement-y,0px))]',
              'transition-transform duration-(--enter) ease-out data-swiping:duration-0 data-starting-style:[transform:translateY(100%)] data-ending-style:[transform:translateY(100%)] data-ending-style:duration-(--leave)',
              tall ? 'h-[88dvh]' : broad ? 'max-h-[calc(100dvh-16px)]' : 'max-h-[88dvh]',
            )}
          >
            <span aria-hidden className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-edge" />
            {inside(Drawer.Title as typeof Dialog.Title, Drawer.Description as typeof Dialog.Description)}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
