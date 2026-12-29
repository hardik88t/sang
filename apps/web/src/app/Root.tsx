import { Outlet } from '@tanstack/react-router';
import { LinkProvider } from '@/ui';
import { RouterLink } from './RouterLink.tsx';

export const Root = () => (
  <LinkProvider value={RouterLink}>
    <Outlet />
  </LinkProvider>
);
