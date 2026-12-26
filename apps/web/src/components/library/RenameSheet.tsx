// A video's name, as this person wants it. Empty gives back the one it came with.
import { useState } from 'react';
import { toast } from 'sonner';
import type { LibrarySource } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';

type Rename = (item: LibrarySource, name: string) => Promise<void>;

export function RenameSheet({ item, onClose, onRename }: { item: LibrarySource | null; onClose: () => void; onRename: Rename }) {
  return (
    <Sheet open={Boolean(item)} onClose={onClose} title="Rename video">
      {item && <RenameForm item={item} onClose={onClose} onRename={onRename} />}
    </Sheet>
  );
}

function RenameForm({ item, onClose, onRename }: { item: LibrarySource; onClose: () => void; onRename: Rename }) {
  const [name, setName] = useState(item.name || '');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3 px-5 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        onRename(item, name.trim())
          .then(() => { toast.success(name.trim() ? 'Renamed' : 'It has its own name back'); onClose(); })
          .catch((err) => toast.error(err instanceof Error && err.message ? err.message : 'That didn’t work'))
          .finally(() => setBusy(false));
      }}
    >
      <Input autoFocus value={name} maxLength={120} placeholder="Its own name" onChange={(e) => setName(e.target.value)} aria-label="Video name" />
      <p className="text-xs text-muted-foreground">Only its name in Sang changes. Leave it empty to go back to the name it came with.</p>
      <div className="flex justify-end"><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  );
}
