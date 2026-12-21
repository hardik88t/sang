import { useEffect } from 'react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { AppShell } from '@/components/AppShell';
import { ShellProvider } from '@/components/ShellContext';
import { HomePage } from '@/routes/HomePage';
import { LoginPage } from '@/routes/LoginPage';
import { WatchPage } from '@/routes/WatchPage';
import { LibrariesPage } from '@/routes/LibrariesPage';
import { SavedPage } from '@/routes/SavedPage';
import { AdminPage } from '@/routes/AdminPage';
import { SettingsPage } from '@/routes/SettingsPage';

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { data: me, isFetched } = useQuery({
    queryKey: ['me'],
    queryFn: () => api.me(),
    staleTime: 30_000,
  });

  // Enforce account-only login redirect cleanly on the client too.
  useEffect(() => {
    if (!isFetched || !me?.hosted) return;
    const isAuthPage = pathname === '/login' || pathname.startsWith('/invite/');
    if (!me.user && !isAuthPage) {
      void navigate({ to: '/login', search: { next: pathname } });
    } else if (me.user && isAuthPage) {
      void navigate({ to: '/' });
    }
  }, [isFetched, me, pathname, navigate]);

  return (
    <ShellProvider>
      <AppShell>
        <Outlet />
      </AppShell>
    </ShellProvider>
  );
}

const rootRoute = createRootRoute({ component: RootComponent });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (s: Record<string, unknown>): { next?: string } => ({
    ...(typeof s.next === 'string' ? { next: s.next } : {}),
  }),
  component: () => <LoginPage />,
});

const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite/$code',
  component: function InviteWrapper() {
    const { code } = inviteRoute.useParams();
    return <LoginPage inviteCode={code} />;
  },
});

const roomRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/r/$roomId',
  validateSearch: (s: Record<string, unknown>): { play?: string; link?: string; t?: number } => {
    const tNum = typeof s.t === 'number' ? s.t : typeof s.t === 'string' && /^\d+$/.test(s.t) ? Number(s.t) : undefined;
    return {
      ...(typeof s.play === 'string' ? { play: s.play } : {}),
      ...(typeof s.link === 'string' ? { link: s.link } : {}),
      ...(tNum !== undefined && Number.isFinite(tNum) ? { t: tNum } : {}),
    };
  },
  component: WatchPage,
});

const librariesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/libraries',
  component: LibrariesPage,
});

const savedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/saved',
  component: SavedPage,
});

const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  component: AdminPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  inviteRoute,
  roomRoute,
  librariesRoute,
  savedRoute,
  adminRoute,
  settingsRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
