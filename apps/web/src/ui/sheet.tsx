import { Dialog } from '@base-ui/react/dialog';
import { Drawer } from '@base-ui/react/drawer';
import { ArrowLeft, X } from 'lucide-react';
import type { ReactNode } from 'react';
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
  children?: ReactNode;
}

const BACK =
  'fixed inset-0 z-40 bg-scrim transition-opacity duration-(--enter) data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--leave)';
const FACE = 'bg-surface text-text shadow-float outline-none flex flex-col overflow-hidden';

/** From the bottom of a phone, pulled down to close; a window in the middle of anything wider.
    Focus goes in, stays in and comes back. Escape closes the top one only. */
export function Sheet({ open, onClose, title, note, onBack, actions, tall, children }: SheetProps) {
  const wide = useWide();
  useBackLayer(open, onClose);
  useBackLayer(open && Boolean(onBack), () => onBack?.());
  const change = (next: boolean) => {
    if (!next) onClose();
  };
  const inside = (Title: typeof Dialog.Title, Note: typeof Dialog.Description) => (
    <>
      <header className="flex shrink-0 items-start gap-3 pt-2 pr-2 pb-3 pl-5 side:pt-4 side:pr-3">
        {onBack && <IconButton label="Back" icon={ArrowLeft} onClick={onBack} className="-ml-3" />}
        <div className="min-w-0 flex-1 pt-1.5">
          <Title className="font-voice text-title">{title}</Title>
          {note && <Note className="mt-1 text-label text-muted">{note}</Note>}
        </div>
        <IconButton label="Close" icon={X} onClick={onClose} />
      </header>
      <div data-sheet className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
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
          <Dialog.Backdrop className={BACK} />
          <Dialog.Popup
            className={cx(
              FACE,
              '-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-40 w-[min(560px,calc(100vw-48px))] rounded-sheet',
              'transition-[opacity,scale] duration-(--enter) ease-out data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--leave)',
              tall ? 'h-[min(720px,86dvh)]' : 'max-h-[86dvh]',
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
        <Drawer.Backdrop
          className={cx(BACK, 'opacity-[calc(1-var(--drawer-swipe-progress,0))] data-swiping:duration-0')}
        />
        <Drawer.Viewport className="fixed inset-0 z-40 flex items-end">
          <Drawer.Popup
            className={cx(
              FACE,
              'w-full rounded-t-sheet pb-(--safe-b) [transform:translateY(var(--drawer-swipe-movement-y,0px))]',
              'transition-transform duration-(--enter) ease-out data-swiping:duration-0 data-starting-style:[transform:translateY(100%)] data-ending-style:[transform:translateY(100%)] data-ending-style:duration-(--leave)',
              tall ? 'h-[88dvh]' : 'max-h-[88dvh]',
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
