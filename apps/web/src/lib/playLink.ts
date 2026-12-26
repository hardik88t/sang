// Playing a pasted link from outside a room (the search box, the + menu): in
// the room you're in, it waits its turn there; otherwise it plays solo.
import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { toast } from 'sonner';
import { useShell } from '@/components/ShellContext';
import { useLibrary } from './media';
import { roomSocket } from './roomSocket';
import { isSolo, SOLO_ROOM } from './soloRoom';

/** The first web address in some pasted text, or null. */
export const linkIn = (text: string) => /https?:\/\/[^\s"'<>]+/i.exec(text)?.[0] ?? null;

export function usePlayLink() {
  const navigate = useNavigate();
  const { mini, activeWatch, openWatch } = useShell();
  const { add } = useLibrary();
  return useCallback(async (url: string, name = '') => {
    if (mini && !isSolo(mini.roomId)) {
      roomSocket.send({ type: 'queue-add', url, title: name || url.replace(/^https?:\/\//, '').slice(0, 60) });
      toast.success(`Added to the queue in ${mini.roomName}`);
      if (name) void add(url, name).catch(() => { /* it plays all the same */ });
      return;
    }
    // Into the Library by that name first, so the player has it too.
    if (name) await add(url, name).catch(() => { /* the player says what's wrong with it */ });
    // Already open on solo: play it even if it's the one it was opened with.
    if (activeWatch?.roomId === SOLO_ROOM) openWatch({ roomId: SOLO_ROOM, link: url, ...(name ? { title: name } : {}), again: true });
    void navigate({ to: '/solo', search: { link: url, ...(name ? { title: name } : {}) } });
  }, [mini, activeWatch, openWatch, navigate, add]);
}
