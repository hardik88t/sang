// Playing a pasted link from outside a room (the search box, the + menu): in
// the room you're in, it waits its turn there; otherwise it opens by itself.
import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useShell } from '@/components/ShellContext';
import { api } from './api';
import { roomSocket } from './roomSocket';

/** The first web address in some pasted text, or null. */
export const linkIn = (text: string) => /https?:\/\/[^\s"'<>]+/i.exec(text)?.[0] ?? null;

export function usePlayLink() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { mini } = useShell();
  return useCallback(async (url: string) => {
    if (mini) {
      roomSocket.send({ type: 'queue-add', url, title: url.replace(/^https?:\/\//, '').slice(0, 60) });
      toast.success(`Added link to Up Next in ${mini.roomName}`);
      return;
    }
    try {
      const room = await api.createRoom({ name: 'Quick Watch', ephemeral: true });
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      void navigate({ to: '/r/$roomId', params: { roomId: room.id }, search: { link: url } });
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [mini, navigate, qc]);
}
