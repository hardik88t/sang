import { useNavigate, useParams, useRouteContext, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect } from 'react';
import { currentRoom, leaveRoom, type Pick } from '@/app/room.ts';
import { useStore } from '@/app/useStore.ts';
import { later } from '@/ui';
import { watchAlone } from './session.ts';

// Most films watched alone never ask it, so they don't wait for it either.
const InRoom = later(async () => (await import('./InRoom.tsx')).InRoom);

const FROM = '/inside/watch/$key';

/** /watch/:key. It only picks the film: AloneHost draws it, beside the pages, so it stays when this one goes. */
export function WatchPage() {
  const { key } = useParams({ from: FROM });
  const { list, shuffle, at } = useSearch({ from: FROM });
  const pick = { key, list, shuffle: shuffle === 'yes', at };
  const room = useStore(currentRoom);
  const router = useRouter();
  const navigate = useNavigate();
  const back = () => (router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' }));
  // Out of the room, this page starts the film.
  return room ? <InRoom room={room} pick={pick} onAlone={leaveRoom} onClose={back} /> : <Start pick={pick} />;
}

function Start({ pick: { key, list, shuffle, at } }: { pick: Pick }) {
  const { viewer } = useRouteContext({ from: FROM });
  const navigate = useNavigate();
  useEffect(() => {
    const session = watchAlone(viewer.username);
    const more = list !== undefined || at !== undefined;
    // The address follows the film, so most of the time it's on already.
    if (more || session.film.get().key !== key) session.play({ key, list, shuffle, at });
    // Out of the address, so that a page that loads again goes on where it was.
    if (more || shuffle) void navigate({ to: '/watch/$key', params: { key }, search: {}, replace: true });
  }, [key, list, shuffle, at, viewer.username, navigate]);
  return null;
}
