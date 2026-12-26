// Picking many videos of a list: hold one (or ⋮, Select), then tap the others.
// A bar says how many are picked and what can be done with them all.
import { useEffect, useMemo, useState } from 'react';
import { CheckCheck, Eye, EyeOff, ListMinus, ListPlus, Trash2, X, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { LibrarySource, LibrarySummary } from '@sang/core';
import { refOf, sourceOf, type LibraryActions } from '@/lib/media';
import { useBackLayer } from '@/lib/backLayer';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/primitives';
import { SaveToPlaylistSheet } from './SaveToPlaylistSheet';

const many = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`;

/** `videos`: everything the list can pick. `isWatched`: is this one watched? */
export function useSelect({ lib, videos, playlist, isWatched }: {
  lib: LibraryActions;
  videos: LibrarySource[];
  /** The playlist they're listed in, when they are. */
  playlist?: LibrarySummary;
  isWatched: (s: LibrarySource) => boolean;
}) {
  const [refs, setRefs] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState<LibrarySource[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Only what's still in the list counts: one may have gone from another device.
  const picked = useMemo(() => (refs.size ? videos.filter((v) => refs.has(refOf(v))) : []), [refs, videos]);
  const on = picked.length > 0;
  const clear = () => setRefs(new Set());
  useBackLayer(on, clear);

  const sheetOpen = Boolean(saving) || asking;
  useEffect(() => {
    if (!on || sheetOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) clear(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on, sheetOpen]);

  const toggle = (s: LibrarySource) => setRefs((was) => {
    const next = new Set(was);
    if (!next.delete(refOf(s))) next.add(refOf(s));
    return next;
  });
  const start = (s: LibrarySource) => setRefs((was) => new Set([...was, refOf(s)]));

  const attempt = async (go: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await go();
      toast.success(done);
      setAsking(false);
      clear();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'That didn’t work');
    } finally {
      setBusy(false);
    }
  };

  const n = picked.length;
  const allWatched = on && picked.every(isWatched);
  const own = new Set(on ? lib.videos.filter((v) => v.type !== 'film').map(refOf) : []);
  // Videos of an imported playlist, and films on the PC, aren't the Library's to delete.
  const deletable = picked.flatMap((s) => (own.has(refOf(s)) ? lib.videos.find((v) => refOf(v) === refOf(s)) || [] : []));
  const stay = n - deletable.length;
  const fromList = playlist?.mine && !sourceOf(playlist) ? playlist : null;

  const actions: Array<{ label: string; icon: LucideIcon; danger?: boolean; onClick: () => void }> = [
    allWatched
      ? { label: 'Not watched', icon: EyeOff, onClick: () => void attempt(() => lib.markWatched(picked, false), `Marked ${many(n)} as not watched`) }
      : { label: 'Watched', icon: Eye, onClick: () => void attempt(() => lib.markWatched(picked, true), `Marked ${many(n)} as watched`) },
    ...(lib.canManage ? [{ label: 'Playlist', icon: ListPlus, onClick: () => setSaving(picked) }] : []),
    ...(fromList ? [{ label: 'Remove', icon: ListMinus, onClick: () => setAsking(true) }] : []),
    ...(!playlist ? [{
      label: 'Delete', icon: Trash2, danger: true,
      onClick: () => (deletable.length ? setAsking(true) : toast.info('These come from an imported playlist or a PC folder, so they can’t be deleted here')),
    }] : []),
  ];

  const ui = (
    <>
      {on && (
        <>
          <div role="toolbar" aria-label="Picked videos" data-selecting className="fixed inset-x-0 top-0 z-[55] flex h-14 items-center gap-1 border-b border-border bg-background px-2 md:px-4" style={{ paddingTop: 'env(safe-area-inset-top)', height: 'calc(56px + env(safe-area-inset-top))' }}>
            <button type="button" onClick={clear} aria-label="Stop picking" title="Stop picking (Esc)" className="sang-icon-btn"><X className="h-5 w-5" /></button>
            <span role="status" className="min-w-0 flex-1 truncate text-[16px] font-medium">{n} picked</span>
            {n < videos.length && (
              <button type="button" onClick={() => setRefs(new Set(videos.map(refOf)))} className="sang-chip-btn !h-9"><CheckCheck className="h-4 w-4" /> <span>All {videos.length}</span></button>
            )}
            <span className="ml-2 hidden gap-2 md:flex">
              {actions.map((a) => (
                <button key={a.label} type="button" disabled={busy} onClick={a.onClick} className={`sang-chip-btn !h-9 ${a.danger ? '!text-[var(--bad)]' : ''}`}><a.icon className="h-4 w-4" /> <span>{a.label}</span></button>
              ))}
            </span>
          </div>
          {/* On a phone the actions sit over the bottom bar, in reach of a thumb. */}
          <div className="fixed inset-x-0 bottom-0 z-[55] flex items-center justify-around border-t border-border bg-background px-1 pt-1 md:hidden" style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
            {actions.map((a) => (
              <button key={a.label} type="button" disabled={busy} onClick={a.onClick} className={`flex min-h-[48px] flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium disabled:opacity-60 ${a.danger ? 'text-[var(--bad)]' : ''}`}>
                <a.icon className="h-5 w-5" /> <span>{a.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <SaveToPlaylistSheet items={saving} onClose={() => setSaving(null)} onMade={clear} />
      <Sheet open={asking && on} onClose={() => setAsking(false)} title={fromList ? `Remove ${many(n)}?` : `Delete ${many(deletable.length)}?`}>
        <div className="space-y-4 px-5 pb-4">
          <p className="text-sm text-muted-foreground">
            {fromList
              ? `Out of ${fromList.name}. ${n === 1 ? 'It stays' : 'They stay'} in your Library.`
              : `Out of your Library, your playlists and your history. This can’t be undone.${stay ? ` ${many(stay)} from an imported playlist or a PC folder ${stay === 1 ? 'stays' : 'stay'}.` : ''}`}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAsking(false)}>Cancel</Button>
            {fromList
              ? <Button disabled={busy} onClick={() => void attempt(() => lib.takeOut(fromList, picked), `Removed ${many(n)} from ${fromList.name}`)}><ListMinus className="h-4 w-4" /> Remove</Button>
              : <Button variant="destructive" disabled={busy} onClick={() => void attempt(() => lib.remove(deletable), `Deleted ${many(deletable.length)}`)}><Trash2 className="h-4 w-4" /> Delete</Button>}
          </div>
        </div>
      </Sheet>
    </>
  );

  return {
    on, clear, start, ui,
    /** What a row needs to be picked. */
    row: (s: LibrarySource) => ({ picking: on, picked: on && refs.has(refOf(s)), onPick: () => toggle(s) }),
  };
}
