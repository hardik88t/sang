// "Save to playlist": tick which of your own playlists a video is in, or make a
// new one with it. Each tick is saved at once. (Imported playlists aren't
// listed: those follow their source.)
import { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { LibrarySource, LibrarySummary, Visibility } from '@sang/core';
import { itemsOf, useLibrary } from '@/lib/media';
import { VisibilityIcon } from '@/components/Visibility';
import { Sheet } from '@/components/ui/primitives';
import { NewPlaylistForm } from './NewPlaylistSheet';

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work');

export function SaveToPlaylistSheet({ item, onClose }: { item: LibrarySource | null; onClose: () => void }) {
  const lib = useLibrary();
  const [busy, setBusy] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  useEffect(() => setMaking(false), [item]);

  const own = item && lib.videos.find((v) => v.mediaId && v.mediaId === item.mediaId);
  const shares = own?.visibility && own.visibility !== 'private';

  const toggle = async (l: LibrarySummary, on: boolean) => {
    if (!item) return;
    setBusy(l.id);
    try {
      if (on) await lib.takeOut(l, item);
      else await lib.saveTo(l, item);
      toast.success(on ? `Removed from ${l.name}` : `Saved to ${l.name}`);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const make = async (name: string, visibility?: Visibility) => {
    if (!item) return;
    await lib.create(name, [item], visibility);
    toast.success(`Saved to ${name}`);
    onClose();
  };

  return (
    <Sheet open={Boolean(item)} onClose={onClose} title={making ? 'New playlist' : 'Save to playlist'} subtitle={item?.name || undefined}>
      {item && making && <NewPlaylistForm hosted={lib.hosted} onCancel={() => setMaking(false)} onCreate={make} />}
      {item && !making && (
        <div className="pb-3">
          {shares && (
            <p className="px-5 pb-2 text-xs text-muted-foreground">In a playlist, whoever sees the playlist sees it. A link you shared for this video alone stops working.</p>
          )}
          {lib.own.map((l) => {
            const on = Boolean(lib.inPlaylist(l, item));
            const n = itemsOf(l).length;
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
                  <small className="block text-xs text-muted-foreground">{n} {n === 1 ? 'video' : 'videos'}</small>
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
