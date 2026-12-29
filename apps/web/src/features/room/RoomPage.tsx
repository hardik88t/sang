import { useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { enterRoom } from './enter.ts';

/** /r/:id. It only goes in: RoomHost draws the room, beside the pages, so it stays when this one goes. */
export function RoomPage() {
  const { id } = useParams({ from: '/inside/r/$id' });
  useEffect(() => {
    enterRoom(id);
  }, [id]);
  return null;
}
