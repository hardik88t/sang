import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { NotFound } from '../screens/NotFound.tsx';
import { Trouble } from '../screens/Trouble.tsx';
import { Shell } from '../shell/Shell.tsx';
import { meQuery, queryClient } from './queries.ts';

// Every page there is. Each loads its own code, and the router fetches it as soon as a finger comes near the link.

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: Outlet });

const signIn = createRoute({
  getParentRoute: () => root,
  path: '/signin',
  validateSearch: (search: Record<string, unknown>): { to?: string } => {
    // Only a page of ours: `//elsewhere` would leave.
    const to = typeof search.to === 'string' && /^\/(?![/\\])/.test(search.to) ? search.to : undefined;
    return to ? { to } : {};
  },
  component: lazyRouteComponent(() => import('../features/auth/SignInPage.tsx'), 'SignInPage'),
});

const invite = createRoute({
  getParentRoute: () => root,
  path: '/invite',
  component: lazyRouteComponent(() => import('../features/auth/InvitePage.tsx'), 'InvitePage'),
});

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

const framed = createRoute({ getParentRoute: () => inside, id: 'framed', component: Shell });
const home = createRoute({
  getParentRoute: () => framed,
  path: '/',
  component: lazyRouteComponent(() => import('../screens/HomePage.tsx'), 'HomePage'),
});

/** The room has the whole window to itself. */
const room = createRoute({
  getParentRoute: () => inside,
  path: '/r/$id',
  component: lazyRouteComponent(() => import('../features/room/RoomPage.tsx'), 'RoomPage'),
});

export const router = createRouter({
  routeTree: root.addChildren([signIn, invite, inside.addChildren([framed.addChildren([home]), room])]),
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: Trouble,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
