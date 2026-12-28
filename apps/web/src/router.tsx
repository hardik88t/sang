import { useEffect, useState } from 'react';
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
import { SOLO_ROOM } from '@/lib/soloRoom';
import { AppShell } from '@/components/AppShell';
import { ShellProvider, useShell } from '@/components/ShellContext';
import { HomePage } from '@/routes/HomePage';
import { LoginPage } from '@/routes/LoginPage';
import { SignInLinkPage } from '@/routes/SignInLinkPage';
import { LibraryPage } from '@/routes/LibraryPage';
import { PlaylistPage } from '@/routes/PlaylistPage';
import { VideoPage } from '@/routes/VideoPage';
import { OpenLinkPage } from '@/routes/OpenLinkPage';
import { RoomPage } from '@/routes/RoomPage';
import { RoomsPage } from '@/routes/RoomsPage';
import { SavedPage } from '@/routes/SavedPage';
import { AdminPage } from '@/routes/AdminPage';
import { StoragePage } from '@/routes/StoragePage';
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
    const isInvite = pathname.startsWith('/invite/') || pathname === '/signin';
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

// A sign-in link from the admin: its word is after the #.
const signInLinkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signin',
  component: function SignInLinkWrapper() {
    const hash = useRouterState({ select: (s) => s.location.hash });
    return <SignInLinkPage key={hash} token={hash} />;
  },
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

const roomsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/rooms',
  component: RoomsPage,
});

const roomDetailsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/rooms/$roomId',
  component: function RoomDetailsWrapper() {
    const { roomId } = roomDetailsRoute.useParams();
    return <RoomPage key={roomId} roomId={roomId} />;
  },
});

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  component: LibraryPage,
});

// Its address before playlists were called that.
const librariesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/libraries',
  component: LibraryPage,
});

const playlistRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/playlist/$id',
  component: function PlaylistWrapper() {
    const { id } = playlistRoute.useParams();
    return <PlaylistPage key={id} id={id} />;
  },
});

const videoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/video/$id',
  component: function VideoWrapper() {
    const { id } = videoRoute.useParams();
    return <VideoPage key={id} id={id} />;
  },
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

const storageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/storage',
  component: StoragePage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
});

// Watching without a room: the same player page, on a room inside this tab
// (lib/soloRoom.ts). A copy saved on this device plays in the plain offline
// player when there's no internet, or nothing to ask Sang for but the copy.
function SoloRoute() {
  const search = soloRoute.useSearch();
  const navigate = useNavigate();
  const { openWatch, leaveWatch, activeWatch } = useShell();
  const known = search.play || (search.movie !== search.src ? search.movie : undefined);
  const { src, link, title, t } = search;
  const [offline] = useState(() => !navigator.onLine);
  const copyOnly = Boolean(src && (offline || !(known || link)));
  const open = activeWatch?.roomId === SOLO_ROOM;

  useEffect(() => {
    if (copyOnly) leaveWatch();
    else if (known || link) openWatch({ roomId: SOLO_ROOM, play: known, link, title, t });
    else if (!open) void navigate({ to: '/', replace: true });
  }, [copyOnly, known, link, title, t, open, openWatch, leaveWatch, navigate]);

  return copyOnly ? <SoloPlayerPage /> : null;
}

const soloRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/solo',
  validateSearch: (s: Record<string, unknown>): { src?: string; movie?: string; play?: string; link?: string; title?: string; t?: number } => {
    const tNum = typeof s.t === 'number' ? s.t : typeof s.t === 'string' && /^\d+$/.test(s.t) ? Number(s.t) : undefined;
    return {
      ...(typeof s.src === 'string' ? { src: s.src } : {}),
      ...(typeof s.movie === 'string' ? { movie: s.movie } : {}),
      ...(typeof s.play === 'string' ? { play: s.play } : {}),
      ...(typeof s.link === 'string' ? { link: s.link } : {}),
      ...(typeof s.title === 'string' ? { title: s.title } : {}),
      ...(tNum !== undefined && Number.isFinite(tNum) ? { t: tNum } : {}),
    };
  },
  component: SoloRoute,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  signInLinkRoute,
  inviteRoute,
  roomRoute,
  roomsRoute,
  roomDetailsRoute,
  libraryRoute,
  librariesRoute,
  playlistRoute,
  videoRoute,
  openLinkRoute,
  savedRoute,
  adminRoute,
  storageRoute,
  settingsRoute,
  soloRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
