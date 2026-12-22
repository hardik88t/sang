// "Save all to a playlist": every video of one playlist into another of yours,
// or into a new one. They're copies: they stay if the first one changes.
import { useEffect, useState } from 'react';
import { ListVideo, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { LibrarySummary } from '@sang/core';
import { itemsOf, useLibrary } from '@/lib/media';
import { Sheet } from '@/components/ui/primitives';
import { NewPlaylistForm } from './NewPlaylistSheet';

export function CopyPlaylistSheet({ from, onClose }: { from: LibrarySummary | null; onClose: () => void }) {
  const lib = useLibrary();
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setMaking(false), [from]);

  const said = ({ added, left }: { added: number; left: number }, name: string) => {
    toast.success(`Saved ${added} ${added === 1 ? 'video' : 'videos'} to ${name}`, left ? { description: `It’s full now: ${left} didn’t fit.` } : undefined);
    onClose();
  };
  const copy = async (to: LibrarySummary) => {
    if (!from || busy) return;
    setBusy(true);
    try {
      said(await lib.copyTo(from, to), to.name);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'That didn’t work');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={Boolean(from)} onClose={onClose} title={making ? 'New playlist' : 'Save all to a playlist'} subtitle={from?.name}>
      {from && making && (
        <NewPlaylistForm hosted={lib.hosted} onCancel={() => setMaking(false)} onCreate={async (name, visibility) => said(await lib.createFrom(name, from, visibility), name)} />
      )}
      {from && !making && (
        <div className="pb-3">
          {lib.own.filter((l) => l.id !== from.id).map((l) => {
            const n = itemsOf(l).length;
            return (
              <button key={l.id} type="button" disabled={busy} onClick={() => void copy(l)} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer disabled:opacity-60">
                <ListVideo className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{l.name}</span>
                  <small className="block text-xs text-muted-foreground">{n} {n === 1 ? 'video' : 'videos'}</small>
                </span>
              </button>
            );
          })}
          <button type="button" onClick={() => setMaking(true)} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer">
            <Plus className="h-5 w-5 shrink-0" />
            <span className="text-[15px] font-medium">New playlist</span>
          </button>
        </div>
      )}
    </Sheet>
  );
}
