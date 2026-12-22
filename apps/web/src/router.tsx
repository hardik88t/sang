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
import { ShellProvider, useShell } from '@/components/ShellContext';
import { HomePage } from '@/routes/HomePage';
import { LoginPage } from '@/routes/LoginPage';
import { LibrariesPage } from '@/routes/LibrariesPage';
import { OpenLinkPage } from '@/routes/OpenLinkPage';
import { SavedPage } from '@/routes/SavedPage';
import { AdminPage } from '@/routes/AdminPage';
import { SettingsPage } from '@/routes/SettingsPage';
import { SoloPlayerPage } from '@/routes/SoloPlayerPage';

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { data: me, isFetched } = useQuery({
    queryKey: ['me'],
    queryFn: () => api.me(),
    staleTime: 30_000,
  });

  // Enforce account-only login redirect cleanly on the client too (offline-safe & preserves /invite notice).
  useEffect(() => {
    if (!isFetched || !me?.hosted) return;
    if (!navigator.onLine) return;
    const isLogin = pathname === '/login';
    const isInvite = pathname.startsWith('/invite/');
    if (!me.user && !isLogin && !isInvite) {
      void navigate({ to: '/login', search: { next: pathname } });
    } else if (me.user && isLogin) {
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

function WatchRouteBridge() {
  const { roomId } = roomRoute.useParams();
  const search = roomRoute.useSearch();
  const { openWatch } = useShell();

  useEffect(() => {
    openWatch({ roomId, play: search.play, link: search.link, t: search.t });
  }, [roomId, search.play, search.link, search.t, openWatch]);

  return null;
}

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
  component: WatchRouteBridge,
});

const librariesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/libraries',
  component: LibrariesPage,
});

const openLinkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/l/$key',
  component: function OpenLinkWrapper() {
    const { key } = openLinkRoute.useParams();
    return <OpenLinkPage shareKey={key} />;
  },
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

const soloRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/solo',
  validateSearch: (s: Record<string, unknown>): { src?: string; movie?: string; title?: string; t?: number } => {
    const tNum = typeof s.t === 'number' ? s.t : typeof s.t === 'string' && /^\d+$/.test(s.t) ? Number(s.t) : undefined;
    return {
      ...(typeof s.src === 'string' ? { src: s.src } : {}),
      ...(typeof s.movie === 'string' ? { movie: s.movie } : {}),
      ...(typeof s.title === 'string' ? { title: s.title } : {}),
      ...(tNum !== undefined && Number.isFinite(tNum) ? { t: tNum } : {}),
    };
  },
  component: SoloPlayerPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  inviteRoute,
  roomRoute,
  librariesRoute,
  openLinkRoute,
  savedRoute,
  adminRoute,
  settingsRoute,
  soloRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
