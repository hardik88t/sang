// "Add to Library" from the + menu: the Library page's own Add link sheet.
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useLibrary } from '@/lib/media';
import { AddLinkSheet, MINE, NEW } from './AddLinkSheet';

export function AddToLibrary({ onClose }: { onClose: () => void }) {
  const lib = useLibrary();
  return (
    <AddLinkSheet
      open
      onClose={onClose}
      hosted={lib.hosted}
      libraries={lib.playlists.filter((l) => l.mine)}
      onAdd={async ({ link, title, target, newName }) => {
        const add = { link, ...(title ? { title } : {}) };
        if (target === MINE) await lib.add(link, title);
        else if (target === NEW) lib.refresh(await api.createLibrary({ name: newName || 'New playlist', add }));
        else lib.refresh(await api.updateLibrary(target, { add }));
        toast.success(target === MINE ? 'Added to your Library' : target === NEW ? 'Playlist made' : 'Saved to the playlist');
      }}
    />
  );
}
