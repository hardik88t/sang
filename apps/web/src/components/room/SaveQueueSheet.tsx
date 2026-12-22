// Saves a room's queue as a playlist in the Library of whoever presses Save:
// the video playing, then the queue, in order.
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import type { LibrarySource, QueueItem } from '@sang/core';
import { useLibrary } from '@/lib/media';
import { queueToSave, saveQueue } from '@/lib/queue';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';

const videos = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`;

export function SaveQueueSheet({ open, onClose, suggested, playing, now, queue }: {
  open: boolean;
  onClose: () => void;
  suggested: string;
  playing: boolean;
  now: LibrarySource | null;
  queue: QueueItem[];
}) {
  const lib = useLibrary();
  const [name, setName] = useState(suggested);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setName(suggested.slice(0, 40)); }, [open, suggested]);
  const { items, left } = queueToSave(now, queue, playing);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !items.length || busy) return;
    setBusy(true);
    try {
      const { saved, failed } = await saveQueue(lib, name.trim(), items);
      if (failed) toast.error(`Saved ${videos(saved)} to ${name.trim()}. ${videos(failed)} couldn’t be added.`);
      else toast.success(`Saved ${videos(saved)} to ${name.trim()} in your Library`);
      onClose();
    } catch (err) {
      toast.error((err as Error).message || 'That didn’t work');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Save the queue as a playlist" subtitle={items.length ? `${videos(items.length)}, kept in your Library` : undefined}>
      <form onSubmit={(e) => void save(e)} className="space-y-3 px-5 pb-4 pt-1">
        {items.length > 0 && (
          <Input aria-label="Playlist name" placeholder="Playlist name" maxLength={40} required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        )}
        {left > 0 && (
          <p className="m-0 text-xs text-muted-foreground">
            {items.length ? `${videos(left)} from the PC’s own folders or shared from a device won’t be in it.` : 'These videos come from the PC’s own folders or a device, so a playlist can’t hold them.'}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{items.length ? 'Cancel' : 'Close'}</Button>
          {items.length > 0 && <Button type="submit" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save'}</Button>}
        </div>
      </form>
    </Sheet>
  );
}
