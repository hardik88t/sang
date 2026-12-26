// The Add link sheet with the adding done: into the Library or a playlist, then
// a word on where it went. A folder or a YouTube playlist opens as its playlist.
import { useNavigate } from '@tanstack/react-router';
import { toast } from 'sonner';
import { useLibrary } from '@/lib/media';
import { api } from '@/lib/api';
import { AddLinkSheet, MINE, NEW, type AddLinkInput } from './AddLinkSheet';

export function AddToLibrary({ open, onClose, initialTarget = MINE }: { open: boolean; onClose: () => void; initialTarget?: string }) {
  const navigate = useNavigate();
  const lib = useLibrary();
  const add = async ({ link, title, target, newName }: AddLinkInput) => {
    const named = { link, ...(title ? { title } : {}) };
    if (target === MINE) {
      const { made, renamed } = await lib.add(link, title);
      if (made) void navigate({ to: '/playlist/$id', params: { id: made } });
      else toast.success(renamed ? 'You had it already. It has the new name now' : 'Added to your Library');
    } else if (target === NEW) {
      lib.refresh(await api.createLibrary({ name: newName || 'New playlist', add: named }));
      toast.success('Playlist made');
    } else {
      lib.refresh(await api.updateLibrary(target, { add: named }));
      toast.success('Saved to the playlist');
    }
  };
  return <AddLinkSheet open={open} onClose={onClose} hosted={lib.hosted} libraries={lib.own} initialTarget={initialTarget} onAdd={add} />;
}
