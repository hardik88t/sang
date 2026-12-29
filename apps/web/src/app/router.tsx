import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  notFound,
  redirect,
} from '@tanstack/react-router';
import { readView } from '@/features/library/address.ts';
import { NotFound } from '@/screens/NotFound.tsx';
import { Trouble } from '@/screens/Trouble.tsx';
import { meQuery, queryClient, roomsQuery } from './queries.ts';
import { Root } from './Root.tsx';

// Every page there is. Each loads its own code, and the router fetches it as soon as a finger comes near the link.

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: Root });

const signIn = createRoute({
  getParentRoute: () => root,
  path: '/signin',
  validateSearch: (search: Record<string, unknown>): { to?: string } => {
    // Only a page of ours: `//elsewhere` would leave.
    const to = typeof search.to === 'string' && /^\/(?![/\\])/.test(search.to) ? search.to : undefined;
    return to ? { to } : {};
  },
  component: lazyRouteComponent(() => import('@/features/auth/SignInPage.tsx'), 'SignInPage'),
});

const invite = createRoute({
  getParentRoute: () => root,
  path: '/invite',
  component: lazyRouteComponent(() => import('@/features/auth/InvitePage.tsx'), 'InvitePage'),
});

/** Asks for what a page shows beside its code. The page doesn't wait for this: it asks for the same itself. */
function ahead(what: (ask: typeof import('@/features/library/ahead.ts')) => void) {
  import('@/features/library/ahead.ts').then(what, () => {});
}

/** Everything below is for someone who is signed in. */
const inside = createRoute({
  getParentRoute: () => root,
  id: 'inside',
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me.viewer) throw redirect({ to: '/signin', search: { to: location.href } });
    return { viewer: me.viewer, me };
  },
});

const framed = createRoute({
  getParentRoute: () => inside,
  id: 'framed',
  loader: ({ context }) => void context.queryClient.prefetchQuery(roomsQuery),
  component: lazyRouteComponent(() => import('@/shell/Shell.tsx'), 'Shell'),
});
const home = createRoute({
  getParentRoute: () => framed,
  path: '/',
  loader: () => ahead((ask) => ask.home()),
  component: lazyRouteComponent(() => import('@/screens/home/HomePage.tsx'), 'HomePage'),
});

const rooms = createRoute({
  getParentRoute: () => framed,
  path: '/rooms',
  component: lazyRouteComponent(() => import('@/screens/rooms/RoomsPage.tsx'), 'RoomsPage'),
});
const roomDetails = createRoute({
  getParentRoute: () => framed,
  path: '/rooms/$id',
  component: lazyRouteComponent(() => import('@/screens/rooms/RoomDetailsPage.tsx'), 'RoomDetailsPage'),
});
const you = createRoute({
  getParentRoute: () => framed,
  path: '/you',
  component: lazyRouteComponent(() => import('@/screens/you/YouPage.tsx'), 'YouPage'),
});
/** From other apps' share menus (public/manifest.webmanifest). */
const share = createRoute({
  getParentRoute: () => framed,
  path: '/share',
  validateSearch: (search: Record<string, unknown>): { title?: string; text?: string; url?: string } =>
    Object.fromEntries(['title', 'text', 'url'].flatMap((key) => (search[key] ? [[key, String(search[key])]] : []))),
  component: lazyRouteComponent(() => import('@/screens/search/SharePage.tsx'), 'SharePage'),
});
const settings = createRoute({
  getParentRoute: () => framed,
  path: '/you/settings',
  component: lazyRouteComponent(() => import('@/screens/you/SettingsPage.tsx'), 'SettingsPage'),
});

const library = createRoute({
  getParentRoute: () => framed,
  path: '/library',
  validateSearch: readView,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => ahead((ask) => ask.library(deps)),
  component: lazyRouteComponent(() => import('@/screens/library/LibraryPage.tsx'), 'LibraryPage'),
});
const playlist = createRoute({
  getParentRoute: () => framed,
  path: '/playlist/$id',
  loader: ({ params }) => ahead((ask) => ask.playlist(params.id)),
  component: lazyRouteComponent(() => import('@/screens/playlist/PlaylistPage.tsx'), 'PlaylistPage'),
});
const video = createRoute({
  getParentRoute: () => framed,
  path: '/video/$key',
  loader: ({ params }) => ahead((ask) => ask.video(params.key)),
  component: lazyRouteComponent(() => import('@/screens/video/VideoPage.tsx'), 'VideoPage'),
});
/** A link someone sent. */
const shared = createRoute({
  getParentRoute: () => framed,
  path: '/l/$share',
  component: lazyRouteComponent(() => import('@/screens/shared/SharedPage.tsx'), 'SharedPage'),
});
const account = createRoute({
  getParentRoute: () => framed,
  path: '/you/account',
  component: lazyRouteComponent(() => import('@/features/account/AccountPage.tsx'), 'AccountPage'),
});

/** The server says no to anyone else, whatever the page shows: for them these pages aren't there. */
const admins = createRoute({
  getParentRoute: () => framed,
  id: 'admins',
  beforeLoad: ({ context }) => {
    if (context.viewer.role !== 'admin') throw notFound();
  },
  notFoundComponent: NotFound,
});
const admin = createRoute({
  getParentRoute: () => admins,
  path: '/admin',
  component: lazyRouteComponent(() => import('@/features/admin/AdminPage.tsx'), 'AdminPage'),
});
const adminLog = createRoute({
  getParentRoute: () => admins,
  path: '/admin/log',
  component: lazyRouteComponent(() => import('@/features/admin/AdminLogPage.tsx'), 'AdminLogPage'),
});

/** The room has the whole window to itself. */
const room = createRoute({
  getParentRoute: () => inside,
  path: '/r/$id',
  /** What to put in the room's queue on the way in: a video, or a playlist. */
  validateSearch: ({ add, playlist }: Record<string, unknown>): { add?: string; playlist?: string } => ({
    ...(typeof add === 'string' && { add }),
    ...(typeof playlist === 'string' && { playlist }),
  }),
  component: lazyRouteComponent(() => import('@/features/room/RoomPage.tsx'), 'RoomPage'),
});

export const router = createRouter({
  routeTree: root.addChildren([
    signIn,
    invite,
    inside.addChildren([
      framed.addChildren([
        home,
        rooms,
        roomDetails,
        library,
        playlist,
        video,
        shared,
        share,
        you,
        settings,
        account,
        admins.addChildren([admin, adminLog]),
      ]),
      room,
    ]),
  ]),
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
  // Outside the shell, which has the page's <main> otherwise.
  defaultNotFoundComponent: () => (
    <main>
      <NotFound />
    </main>
  ),
  defaultErrorComponent: Trouble,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
