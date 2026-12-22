// "Add to library…" for one of Your media: pick a library, or name a new one.
import { useEffect, useState } from 'react';
import { FolderOpen, Plus } from 'lucide-react';
import { nameHue, type LibrarySummary, type Visibility } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';

export function AddToLibrarySheet({
  item,
  libraries,
  busy,
  onClose,
  onPick,
}: {
  item: { name?: string; visibility?: Visibility } | null;
  libraries: LibrarySummary[];
  busy?: boolean;
  onClose: () => void;
  onPick: (to: { lib: string } | { newName: string }) => void;
}) {
  const [newName, setNewName] = useState('');
  useEffect(() => setNewName(''), [item]);

  return (
    <Sheet open={Boolean(item)} onClose={onClose} title="Add to library" subtitle={item?.name || undefined}>
      {item && (
        <div className="pb-4">
          {item.visibility && <p className="px-5 pb-2 text-xs text-muted-foreground">In a library, whoever sees the library sees it. A link you shared for it alone stops working.</p>}
          {libraries.map((l) => {
            const n = Array.isArray(l.items) ? l.items.length : Array.isArray(l.sources) ? l.sources.length : null;
            return (
              <button
                key={l.id}
                type="button"
                disabled={busy}
                onClick={() => onPick({ lib: l.id })}
                className="flex w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer disabled:opacity-50"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: `hsl(${nameHue(l.name)} 45% 42%)` }}>
                  <FolderOpen className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-medium">{l.name}</div>
                  {n !== null && <div className="text-xs text-muted-foreground">{n} {n === 1 ? 'item' : 'items'}</div>}
                </div>
              </button>
            );
          })}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newName.trim()) onPick({ newName: newName.trim() });
            }}
            className="flex items-center gap-2 px-5 pt-3"
          >
            <Input placeholder="New library name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={40} aria-label="New library name" />
            <Button type="submit" disabled={!newName.trim() || busy} className="shrink-0">
              <Plus className="h-4 w-4" /> New library
            </Button>
          </form>
        </div>
      )}
    </Sheet>
  );
}
