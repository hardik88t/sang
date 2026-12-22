// "New playlist": pick videos from the Library, then give it a name and say
// who can see it.
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { LibrarySource, Visibility } from '@sang/core';
import { refOf } from '@/lib/media';
import { VisibilityPicker } from '@/components/Visibility';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';
import { CoverThumb } from './CoverThumb';
import { coverIcon, itemLabel } from './items';

export function NewPlaylistForm({
  hosted,
  note,
  onCancel,
  onCreate,
}: {
  hosted: boolean;
  note?: string;
  onCancel: () => void;
  onCreate: (name: string, visibility?: Visibility) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [level, setLevel] = useState<Visibility>('private');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        setError('');
        onCreate(name.trim(), hosted ? level : undefined)
          .catch((err) => setError(err instanceof Error && err.message ? err.message : 'That didn’t work'))
          .finally(() => setBusy(false));
      }}
      className="space-y-3 px-5 pb-4"
    >
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <Input autoFocus placeholder="Playlist name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Playlist name" />
      {hosted && <VisibilityPicker kind="library" value={level} onChange={setLevel} />}
      {error && <p role="alert" className="text-xs font-medium text-[var(--bad)]">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="secondary" onClick={onCancel}>Back</Button>
        <Button type="submit" disabled={!name.trim() || busy}>{busy ? 'Creating…' : 'Create'}</Button>
      </div>
    </form>
  );
}

/** Videos of the Library with a tick each. */
export function VideoPicker({ videos, picked, onChange }: { videos: LibrarySource[]; picked: LibrarySource[]; onChange: (next: LibrarySource[]) => void }) {
  const [q, setQ] = useState('');
  const at = (s: LibrarySource) => picked.findIndex((x) => refOf(x) === refOf(s));
  const found = videos.filter((v) => (v.name || '').toLowerCase().includes(q.trim().toLowerCase()));
  const shown = found.slice(0, 200);
  return (
    <>
      {videos.length > 8 && (
        <div className="px-5 pb-2">
          <Input type="search" placeholder="Search your Library" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your Library" />
        </div>
      )}
      {shown.map((s) => {
        const i = at(s);
        const name = s.name || 'Video';
        return (
          <button
            key={s.key || refOf(s)}
            type="button"
            role="checkbox"
            aria-checked={i >= 0}
            onClick={() => onChange(i >= 0 ? picked.filter((_, n) => n !== i) : [...picked, s])}
            className="flex w-full items-center gap-3 px-5 py-2 text-left hover:bg-[var(--hover)] cursor-pointer"
          >
            <CoverThumb srcs={s.thumb ? [s.thumb] : []} name={name} icon={coverIcon(s.type)} small className="w-24 shrink-0 !rounded-lg" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-medium leading-5">{name}</span>
              <small className="block text-xs text-muted-foreground">{itemLabel(s)}</small>
            </span>
            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 text-xs font-semibold ${i >= 0 ? 'border-[var(--chip-on)] bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'border-muted-foreground'}`}>
              {i >= 0 && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
            </span>
          </button>
        );
      })}
      {found.length > shown.length && <p className="px-5 py-3 text-center text-xs text-muted-foreground">{found.length - shown.length} more. Search to find them.</p>}
      {shown.length === 0 && <p className="px-5 py-6 text-center text-sm text-muted-foreground">{videos.length ? 'Nothing matches.' : 'No videos to pick yet.'}</p>}
    </>
  );
}

export function NewPlaylistSheet({
  open,
  onClose,
  hosted,
  videos,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  hosted: boolean;
  videos: LibrarySource[];
  onCreate: (name: string, items: LibrarySource[], visibility?: Visibility) => Promise<void>;
}) {
  const [picked, setPicked] = useState<LibrarySource[]>([]);
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    if (!open) return;
    setPicked([]);
    setNaming(videos.length === 0);
    // Only as it opens: the list changing underneath mustn't clear the ticks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const n = picked.length;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New playlist"
      subtitle={naming ? (n ? `${n} ${n === 1 ? 'video' : 'videos'} picked` : undefined) : 'Pick videos from your Library'}
      tall={!naming && videos.length > 5}
    >
      {naming ? (
        <NewPlaylistForm
          hosted={hosted}
          onCancel={() => (videos.length ? setNaming(false) : onClose())}
          onCreate={(name, level) => onCreate(name, picked, level)}
        />
      ) : (
        <div>
          <VideoPicker videos={videos} picked={picked} onChange={setPicked} />
          <div className="sticky bottom-0 flex justify-end border-t border-border bg-popover px-5 py-3">
            <Button onClick={() => setNaming(true)}>{n ? `Next · ${n}` : 'Next'}</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
