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
import { fetched } from '@/ui';
import { dropFirstAnswers } from './firstPage.ts';
import { meQuery, queryClient, roomsQuery } from './queries.ts';
import { Root } from './Root.tsx';

// Every page there is. Each loads its own code, and the router fetches it as soon as a finger comes near the link.

/** The router would load the whole window again when a page's code can't be had, and end the film and the call. */
const page: typeof lazyRouteComponent = (get, name) => lazyRouteComponent(() => fetched(get), name);

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: Root });

const signIn = createRoute({
  getParentRoute: () => root,
  path: '/signin',
  validateSearch: (search: Record<string, unknown>): { to?: string } => {
    // Only a page of ours: `//elsewhere` would leave, and browsers skip a tab or a new line before the second one.
    const to = typeof search.to === 'string' && /^\/(?![/\\\t\n\r])/.test(search.to) ? search.to : undefined;
    return to ? { to } : {};
  },
  component: page(() => import('@/features/auth/SignInPage.tsx'), 'SignInPage'),
});

const invite = createRoute({
  getParentRoute: () => root,
  path: '/invite',
  component: page(() => import('@/features/auth/InvitePage.tsx'), 'InvitePage'),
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
    if (!me.viewer) {
      dropFirstAnswers();
      throw redirect({ to: '/signin', search: { to: location.href } });
    }
    return { viewer: me.viewer, me };
  },
});

const framed = createRoute({
  getParentRoute: () => inside,
  id: 'framed',
  loader: ({ context }) => void context.queryClient.prefetchQuery(roomsQuery),
  component: page(() => import('@/shell/Shell.tsx'), 'Shell'),
  // For an address below one that is there, such as a playlist's without its end. The shell has the page's <main>.
  notFoundComponent: NotFound,
});
const home = createRoute({
  getParentRoute: () => framed,
  path: '/',
  loader: () => ahead((ask) => ask.home()),
  component: page(() => import('@/screens/home/HomePage.tsx'), 'HomePage'),
});

const rooms = createRoute({
  getParentRoute: () => framed,
  path: '/rooms',
  component: page(() => import('@/screens/rooms/RoomsPage.tsx'), 'RoomsPage'),
});
const roomDetails = createRoute({
  getParentRoute: () => framed,
  path: '/rooms/$id',
  component: page(() => import('@/screens/rooms/RoomDetailsPage.tsx'), 'RoomDetailsPage'),
});
const you = createRoute({
  getParentRoute: () => framed,
  path: '/you',
  component: page(() => import('@/screens/you/YouPage.tsx'), 'YouPage'),
});
/** From other apps' share menus (public/manifest.webmanifest). */
const share = createRoute({
  getParentRoute: () => framed,
  path: '/share',
  validateSearch: (search: Record<string, unknown>): { title?: string; text?: string; url?: string } =>
    Object.fromEntries(['title', 'text', 'url'].flatMap((key) => (search[key] ? [[key, String(search[key])]] : []))),
  component: page(() => import('@/screens/search/SharePage.tsx'), 'SharePage'),
});
const downloads = createRoute({
  getParentRoute: () => framed,
  path: '/you/downloads',
  component: page(() => import('@/screens/you/DownloadsPage.tsx'), 'DownloadsPage'),
});
const settings = createRoute({
  getParentRoute: () => framed,
  path: '/you/settings',
  component: page(() => import('@/screens/you/SettingsPage.tsx'), 'SettingsPage'),
});

const library = createRoute({
  getParentRoute: () => framed,
  path: '/library',
  validateSearch: readView,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => ahead((ask) => ask.library(deps)),
  component: page(() => import('@/screens/library/LibraryPage.tsx'), 'LibraryPage'),
});
const playlist = createRoute({
  getParentRoute: () => framed,
  path: '/playlist/$id',
  loader: ({ params }) => ahead((ask) => ask.playlist(params.id)),
  component: page(() => import('@/screens/playlist/PlaylistPage.tsx'), 'PlaylistPage'),
});
const video = createRoute({
  getParentRoute: () => framed,
  path: '/video/$key',
  loader: ({ params }) => ahead((ask) => ask.video(params.key)),
  component: page(() => import('@/screens/video/VideoPage.tsx'), 'VideoPage'),
});
/** A link someone sent. */
const shared = createRoute({
  getParentRoute: () => framed,
  path: '/l/$share',
  component: page(() => import('@/screens/shared/SharedPage.tsx'), 'SharedPage'),
});
const account = createRoute({
  getParentRoute: () => framed,
  path: '/you/account',
  component: page(() => import('@/features/account/AccountPage.tsx'), 'AccountPage'),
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
  component: page(() => import('@/features/admin/AdminPage.tsx'), 'AdminPage'),
});
const adminLog = createRoute({
  getParentRoute: () => admins,
  path: '/admin/log',
  component: page(() => import('@/features/admin/AdminLogPage.tsx'), 'AdminLogPage'),
});
const storage = createRoute({
  getParentRoute: () => admins,
  path: '/admin/storage',
  component: page(() => import('@/features/kept/StoragePage.tsx'), 'StoragePage'),
});

/** Addresses of the Sang before this one that people may have kept. Links to rooms and to shared things are the same. */
const moved = (
  [
    ['/login', '/'],
    ['/solo', '/'],
    ['/libraries', '/library'],
    ['/saved', '/you/downloads'],
    ['/settings', '/you/settings'],
  ] as const
).map(([path, to]) =>
  createRoute({
    getParentRoute: () => root,
    path,
    beforeLoad: () => {
      throw redirect({ to, replace: true });
    },
  }),
);

/** The room has the whole window to itself. */
const room = createRoute({
  getParentRoute: () => inside,
  path: '/r/$id',
  /** What to put in the room's queue on the way in: a video, or a playlist. */
  validateSearch: ({ add, playlist }: Record<string, unknown>): { add?: string; playlist?: string } => ({
    ...(typeof add === 'string' && { add }),
    ...(typeof playlist === 'string' && { playlist }),
  }),
  component: page(async () => {
    // What it goes into is a part of its own (app/Root.tsx). Without that there is no room to show.
    const [room] = await Promise.all([import('@/features/room/RoomPage.tsx'), import('@/features/room/RoomHost.tsx')]);
    return room;
  }, 'RoomPage'),
});

/** A film for one, with the window to itself as well. */
const watch = createRoute({
  getParentRoute: () => inside,
  path: '/watch/$key',
  /** Written by features/library/places.ts. */
  validateSearch: ({
    list,
    shuffle,
    at,
  }: Record<string, unknown>): { list?: string; shuffle?: 'yes'; at?: number } => ({
    ...(typeof list === 'string' && { list }),
    ...(shuffle === 'yes' && { shuffle }),
    ...(typeof at === 'number' && at >= 0 && { at }),
  }),
  component: page(async () => {
    // As with the room: what draws the film is a part of its own.
    const [watch] = await Promise.all([
      import('@/features/alone/WatchPage.tsx'),
      import('@/features/alone/AloneHost.tsx'),
    ]);
    return watch;
  }, 'WatchPage'),
});

export const router = createRouter({
  routeTree: root.addChildren([
    signIn,
    invite,
    ...moved,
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
        downloads,
        account,
        admins.addChildren([admin, adminLog, storage]),
      ]),
      room,
      watch,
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
