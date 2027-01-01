import { Outlet } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { spaceSheet } from '@/features/downloads/spaceSheet.ts';
import { LinkProvider, later } from '@/ui';
import { RouterLink } from './RouterLink.tsx';
import { currentAlone, currentRoom } from './room.ts';
import { useStore } from './useStore.ts';

// Their pages bring these with them (router.tsx), and say so when they can't.
const RoomHost = lazy(async () => ({ default: (await import('@/features/room/RoomHost.tsx')).RoomHost }));
const AloneHost = lazy(async () => ({ default: (await import('@/features/alone/AloneHost.tsx')).AloneHost }));

const SpaceHost = later(async () => (await import('@/features/downloads/SpaceHost.tsx')).SpaceHost);
const closeSpace = () => spaceSheet.set(false);

/** Around every page. The room, or the film someone watches alone, is beside them: it goes on while the pages change. */
export function Root() {
  const inRoom = useStore(currentRoom) !== null;
  const alone = useStore(currentAlone) !== null;
  const space = useStore(spaceSheet);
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
      <SpaceHost open={space} onClose={closeSpace} />
    </LinkProvider>
  );
}
