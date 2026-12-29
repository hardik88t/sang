import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useEffect } from 'react';
import { bringing } from '../queue/bringing.ts';
import { enterRoom } from './enter.ts';

/** /r/:id. It only goes in: RoomHost draws the room, beside the pages, so it stays when this one goes. */
export function RoomPage() {
  const { id } = useParams({ from: '/inside/r/$id' });
  const { add, playlist } = useSearch({ from: '/inside/r/$id' });
  const navigate = useNavigate();
  useEffect(() => {
    const { playback } = enterRoom(id);
    if (!add && !playlist) return;
    void bringing((it) => it.bringAlong(playback.player, { add, playlist }));
    // Out of the address, so that a page that loads again brings nothing twice.
    void navigate({ to: '/r/$id', params: { id }, search: {}, replace: true });
  }, [id, add, playlist, navigate]);
  return null;
}
