// "Save to playlist": tick which of your own playlists a video (or many) is in, or
// make a new one with it. Each tick is saved at once. (Imported playlists aren't
// listed: those follow their source.)
import { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { LibrarySource, LibrarySummary, Visibility } from '@sang/core';
import { itemsOf, refOf, useLibrary } from '@/lib/media';
import { VisibilityIcon } from '@/components/Visibility';
import { Sheet } from '@/components/ui/primitives';
import { NewPlaylistForm } from './NewPlaylistSheet';

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work');

export function SaveToPlaylistSheet({ items, onClose, onMade }: { items: LibrarySource[] | null; onClose: () => void; onMade?: () => void }) {
  const lib = useLibrary();
  const [busy, setBusy] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const what = items?.map(refOf).join('\n');
  useEffect(() => setMaking(false), [what]);

  const n = items?.length || 0;
  const those = n === 1 ? '' : `${n} videos `;
  const shares = items?.some((s) => {
    const own = lib.videos.find((v) => v.mediaId && v.mediaId === s.mediaId);
    return own?.visibility && own.visibility !== 'private';
  });

  const toggle = async (l: LibrarySummary, on: boolean) => {
    if (!items) return;
    setBusy(l.id);
    try {
      if (on) {
        await lib.takeOut(l, items);
        toast.success(`Removed ${those}from ${l.name}`);
      } else {
        const { left } = await lib.saveTo(l, items.filter((s) => !lib.inPlaylist(l, s)));
        toast.success(`Saved ${those}to ${l.name}`, left ? { description: `It’s full now: ${left} didn’t fit.` } : undefined);
      }
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const make = async (name: string, visibility?: Visibility) => {
    if (!items) return;
    await lib.create(name, items, visibility);
    toast.success(`Saved ${those}to ${name}`);
    onClose();
    onMade?.();
  };

  return (
    <Sheet open={Boolean(items)} onClose={onClose} title={making ? 'New playlist' : 'Save to playlist'} subtitle={n === 1 ? items![0]!.name || undefined : `${n} videos`}>
      {items && making && <NewPlaylistForm hosted={lib.hosted} onCancel={() => setMaking(false)} onCreate={make} />}
      {items && !making && (
        <div className="pb-3">
          {shares && (
            <p className="px-5 pb-2 text-xs text-muted-foreground">In a playlist, whoever sees the playlist sees it. A link you shared for one video alone stops working.</p>
          )}
          {lib.own.map((l) => {
            const on = items.every((s) => lib.inPlaylist(l, s));
            const has = itemsOf(l).length;
            return (
              <button
                key={l.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={busy !== null}
                onClick={() => void toggle(l, on)}
                className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer disabled:opacity-60"
              >
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded border-2 ${on ? 'border-[var(--chip-on)] bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'border-muted-foreground'}`}>
                  {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{l.name}</span>
                  <small className="block text-xs text-muted-foreground">{has} {has === 1 ? 'video' : 'videos'}</small>
                </span>
                {l.visibility && <VisibilityIcon level={l.visibility} className="h-4 w-4 shrink-0 text-muted-foreground" />}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMaking(true)}
            className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
          >
            <Plus className="h-5 w-5 shrink-0" />
            <span className="text-[15px] font-medium">New playlist</span>
          </button>
        </div>
      )}
    </Sheet>
  );
}
