import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './main.css';
import { watchPage } from './lifecycle.ts';
import { startNative } from './native.ts';
import { queryClient } from './queries.ts';
import { router } from './router.tsx';

watchPage();
await startNative({
  open: (path) => router.history.push(path),
  back: () => router.history.back(),
  canGoBack: () => router.history.canGoBack(),
  onMove: (listener) => router.subscribe('onResolved', listener),
});
const root = document.getElementById('app');
if (root)
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
