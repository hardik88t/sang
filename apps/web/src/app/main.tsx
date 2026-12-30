import { speak } from '@sang/words';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/theme.css';
import { installTouchHold, Toasts, whenQuiet } from '@/ui';
import { watchFirstPage } from './firstPage.ts';
import { watchInstall } from './install.ts';
import { watchPage } from './lifecycle.ts';
import { watchTheme } from './prefs.ts';
import { queryClient } from './queries.ts';
import { router } from './router.tsx';
import { watchOtherTabs } from './whoIsHere.ts';

watchTheme();
installTouchHold();
watchPage();
watchOtherTabs();
watchInstall();
function draw() {
  // This device keeps the app and its films, once there's nothing better to do.
  whenQuiet(() => void import('@/features/downloads/start.ts').then(({ start }) => start()).catch(() => {}));
  const root = document.getElementById('app');
  if (!root) return;
  watchFirstPage(root);
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toasts />
      </QueryClientProvider>
    </StrictMode>,
  );
}
// In the Android app, first hear from it what it can do. A browser loads that code only with a room.
const native = window.sangNative && import('./native.ts').then((it) => it.startNative(router.history));
// The words of another language are there before the first drawing. English, which stands in the code, takes no time.
const { lang } = document.documentElement;
Promise.allSettled([native, speak(lang)]).then(draw);
// Its letters come along with the words. Without them the device's own do.
if (lang.startsWith('gu')) document.fonts.load('1em "Sang Gujarati"', 'ગ').catch(() => {});
