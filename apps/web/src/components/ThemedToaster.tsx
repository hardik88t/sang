import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toaster, toast } from 'sonner';
import { usePrefs } from '@/lib/prefs';

function resolveTheme(choice: 'system' | 'dark' | 'light'): 'dark' | 'light' {
  if (choice === 'dark' || choice === 'light') return choice;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function ThemedToaster() {
  const [prefs] = usePrefs();
  const [resolved, setResolved] = useState<'dark' | 'light'>(() => resolveTheme(prefs.theme));

  useEffect(() => {
    const sync = () => setResolved(resolveTheme(prefs.theme));
    sync();
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [prefs.theme]);

  // Listen for Service Worker updates so installed PWAs always surface a 1-tap Reload prompt!
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    let shown = false;
    const promptReload = (waiting?: ServiceWorker | null) => {
      if (shown) return;
      shown = true;
      toast('New version of Sang is ready', {
        duration: Infinity,
        action: {
          label: 'Reload',
          onClick: () => {
            if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
            window.location.reload();
          },
        },
      });
    };

    let regRef: ServiceWorkerRegistration | null = null;
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      regRef = reg;
      if (reg.waiting && navigator.serviceWorker.controller) {
        promptReload(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            promptReload(next);
          }
        });
      });
    }).catch(() => {});

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void regRef?.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // In fullscreen a page shows only what's inside the fullscreen part.
  const [inside, setInside] = useState<Element | null>(null);
  useEffect(() => {
    const on = () => setInside(document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const toaster = (
    <Toaster
      theme={resolved}
      position="bottom-center"
      offset={16}
      mobileOffset={{ bottom: 72, left: 12, right: 12 }}
      swipeDirections={['left', 'right', 'bottom']}
      closeButton
      toastOptions={{
        classNames: {
          toast: 'sang-toast',
          title: 'sang-toast-title',
          description: 'sang-toast-desc',
          actionButton: 'sang-toast-action',
          cancelButton: 'sang-toast-cancel',
          closeButton: 'sang-toast-close',
        },
      }}
    />
  );
  return inside ? createPortal(toaster, inside) : toaster;
}
