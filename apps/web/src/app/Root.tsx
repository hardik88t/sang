import { Outlet } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { LinkProvider } from '@/ui';
import { RouterLink } from './RouterLink.tsx';
import { currentRoom } from './room.ts';
import { useStore } from './useStore.ts';

// The room's page brings this with it (router.tsx), and says so when it can't.
const RoomHost = lazy(async () => ({ default: (await import('@/features/room/RoomHost.tsx')).RoomHost }));

/** Around every page. The room is beside them, so it goes on while the pages change. */
export function Root() {
  const inRoom = useStore(currentRoom) !== null;
  return (
    <LinkProvider value={RouterLink}>
      <Outlet />
      {inRoom && (
        <Suspense>
          <RoomHost />
        </Suspense>
      )}
    </LinkProvider>
  );
}
