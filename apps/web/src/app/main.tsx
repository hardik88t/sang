import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/theme.css';
import { installTouchHold, Toasts } from '@/ui';
import { watchFirstPage } from './firstPage.ts';
import { watchPage } from './lifecycle.ts';
import { startNative } from './native.ts';
import { watchTheme } from './prefs.ts';
import { queryClient } from './queries.ts';
import { router } from './router.tsx';

watchTheme();
installTouchHold();
watchPage();
await startNative({
  open: (path) => router.history.push(path),
  back: () => router.history.back(),
  canGoBack: () => router.history.canGoBack(),
  onMove: (listener) => router.subscribe('onResolved', listener),
});
watchFirstPage();
const root = document.getElementById('app');
if (root)
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toasts />
      </QueryClientProvider>
    </StrictMode>,
  );
