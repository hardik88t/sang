import { Toast } from '@base-ui/react/toast';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './button.tsx';

const manager = Toast.createToastManager();

/** Only for what can't be seen on the page already: something undone, something that failed elsewhere. */
export function say(text: string, more: { action?: { label: string; onClick: () => void }; bad?: boolean } = {}): void {
  manager.add({
    title: text,
    priority: more.bad ? 'high' : 'low',
    timeout: more.action || more.bad ? 8000 : 4000,
    ...(more.action ? { actionProps: { children: more.action.label, onClick: more.action.onClick } } : {}),
  });
}

function List() {
  const { toasts } = Toast.useToastManager();
  return toasts.map((t) => (
    <Toast.Root
      key={t.id}
      toast={t}
      swipeDirection={['down', 'left', 'right']}
      className="absolute inset-x-0 bottom-0 mx-auto w-fit max-w-full rounded-film bg-text text-bg shadow-float transition-[translate,opacity] duration-(--enter) ease-out [translate:var(--toast-swipe-movement-x)_var(--toast-swipe-movement-y)] data-ending-style:opacity-0 data-starting-style:[translate:0_24px] data-starting-style:opacity-0 data-limited:hidden [&:not(:first-child)]:hidden"
    >
      <Toast.Content className="flex min-h-12 items-center gap-2 py-1 pr-1 pl-4">
        <Toast.Title className="min-w-0 flex-1 font-medium text-label" />
        <Toast.Action className="tap h-9 rounded-full px-3 font-semibold text-label underline underline-offset-3" />
        <Toast.Close
          render={<IconButton label="Close" icon={X} className="text-bg mouse:hover:bg-bg/15 active:bg-bg/15" />}
        />
      </Toast.Content>
    </Toast.Root>
  ));
}

/** Around the whole app, once. One message at a time, above the bar at the bottom. */
export function Toasts({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider toastManager={manager} limit={1}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="fixed inset-x-(--edge-x) bottom-[calc(var(--tabs-h)+var(--safe-b)+12px)] z-60 mx-auto max-w-md outline-none">
          <List />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
