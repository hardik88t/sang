import { Toast } from '@base-ui/react/toast';
import { t } from '@sang/words';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { IconButton } from './button.tsx';
import { type Said, showWith } from './toast.tsx';

const manager = Toast.createToastManager();

function add({ text, action, bad, stay }: Said): void {
  const id = manager.add({
    title: text,
    priority: bad ? 'high' : 'low',
    timeout: stay ? 0 : action || bad ? 8000 : 4000,
    ...(action ? { actionProps: { children: action.label, onClick: press } } : {}),
  });
  function press() {
    manager.close(id);
    action?.onClick();
  }
}

function List() {
  const { toasts } = Toast.useToastManager();
  return toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      swipeDirection={['down', 'left', 'right']}
      className="absolute inset-x-0 bottom-0 mx-auto w-fit max-w-full rounded-film bg-text text-bg shadow-float transition-[translate,opacity] duration-(--enter) ease-out [translate:var(--toast-swipe-movement-x)_var(--toast-swipe-movement-y)] data-ending-style:opacity-0 data-starting-style:[translate:0_24px] data-starting-style:opacity-0 data-limited:hidden [&:not(:first-child)]:hidden"
    >
      <Toast.Content className="flex min-h-12 items-center gap-2 py-1 pr-1 pl-4">
        <Toast.Title className="min-w-0 flex-1 font-medium text-label" />
        <Toast.Action className="tap h-9 rounded-full px-3 font-semibold text-label underline underline-offset-3" />
        <Toast.Close render={<IconButton label={t('Close')} icon={X} look="toast" />} />
      </Toast.Content>
    </Toast.Root>
  ));
}

export function ToastList() {
  useEffect(() => showWith(add), []);
  return (
    <Toast.Provider toastManager={manager} limit={1}>
      <Toast.Portal>
        <Toast.Viewport
          aria-label={t('Notifications')}
          className="fixed right-(--edge-r) left-(--edge-l) bottom-[calc(var(--bar-h)+var(--safe-b)+12px)] z-60 mx-auto max-w-md outline-none"
        >
          <List />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
