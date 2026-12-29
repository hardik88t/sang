import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/theme.css';
import { installTouchHold, Toasts } from '@/ui';
import { fetchFirstPage, watchFirstPage } from './firstPage.ts';
import { watchInstall } from './install.ts';
import { watchPage } from './lifecycle.ts';
import { watchTheme } from './prefs.ts';
import { queryClient } from './queries.ts';
import { router } from './router.tsx';

fetchFirstPage();
watchTheme();
installTouchHold();
watchPage();
watchInstall();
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
