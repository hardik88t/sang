import { Outlet } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { LinkProvider } from '@/ui';
import { RouterLink } from './RouterLink.tsx';
import { currentAlone, currentRoom } from './room.ts';
import { useStore } from './useStore.ts';

// The room's page brings this with it (router.tsx), and says so when it can't.
const RoomHost = lazy(async () => ({ default: (await import('@/features/room/RoomHost.tsx')).RoomHost }));

const AloneHost = lazy(async () => ({ default: (await import('@/features/alone/AloneHost.tsx')).AloneHost }));

/** Around every page. The room, or the film someone watches alone, is beside them: it goes on while the pages change. */
export function Root() {
  const inRoom = useStore(currentRoom) !== null;
  const alone = useStore(currentAlone) !== null;
  return (
    <LinkProvider value={RouterLink}>
      <Outlet />
      {inRoom && (
        <Suspense>
          <RoomHost />
        </Suspense>
      )}
      {alone && (
        <Suspense>
          <AloneHost />
        </Suspense>
      )}
    </LinkProvider>
  );
}
