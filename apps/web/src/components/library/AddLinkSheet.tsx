// "Add link": paste a YouTube link, a Drive folder, a Drive video or any video
// link; say what it looks like, where it goes, and the server's answer if it
// can't be added.
import { useEffect, useState } from 'react';
import { Cloud, FolderOpen, Link2, Plus, Youtube } from 'lucide-react';
import type { LibrarySummary } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Input, Sheet } from '@/components/ui/primitives';
import { linkKind, LINK_KIND_LABEL, type LinkKind } from './linkKind';

export const MINE = '@mine';
export const NEW = '@new';

const KIND_ICON: Record<LinkKind, typeof Link2> = { drive_folder: FolderOpen, drive_file: Cloud, youtube: Youtube, link: Link2 };

export interface AddLinkInput {
  link: string;
  title?: string;
  target: string;
  newName?: string;
}

export function AddLinkSheet({
  open,
  onClose,
  hosted,
  libraries,
  initialTarget = MINE,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  hosted: boolean;
  libraries: LibrarySummary[];
  initialTarget?: string;
  onAdd: (input: AddLinkInput) => Promise<void>;
}) {
  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState(initialTarget);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLink('');
    setTitle('');
    setNewName('');
    setError('');
    setTarget(initialTarget);
  }, [open, initialTarget]);

  const kind = linkKind(link);
  // The PC's Sang keeps a device's own list on the device, single videos only:
  // a Drive folder there goes in a playlist.
  const mineTakesIt = hosted || kind !== 'drive_folder';
  useEffect(() => {
    if (!mineTakesIt && target === MINE) setTarget(libraries[0]?.id ?? NEW);
  }, [mineTakesIt, target, libraries]);

  const ready = link.trim().length > 0 && (target !== NEW || newName.trim().length > 0) && (target !== MINE || mineTakesIt);
  const Icon = kind ? KIND_ICON[kind] : Link2;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await onAdd({ link: link.trim(), ...(title.trim() ? { title: title.trim() } : {}), target, ...(target === NEW ? { newName: newName.trim() } : {}) });
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Couldn’t add that');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Add link" subtitle="YouTube, a Google Drive folder or video, or any video link">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-3 px-5 pb-4"
      >
        <Input
          autoFocus
          placeholder="Paste a link"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setError('');
          }}
          inputMode="url"
          aria-label="Link"
        />
        {kind && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon className="h-3.5 w-3.5" />
            {LINK_KIND_LABEL[kind]}
            {kind === 'drive_folder' ? ': its videos show as one folder' : ''}
          </p>
        )}
        <Input placeholder="Name (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-label="Name" />
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="add-link-target">Save to playlist</label>
          <select
            id="add-link-target"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="h-10 w-full rounded-xl border border-[var(--input-line)] bg-[var(--input)] px-3 text-sm text-foreground"
          >
            <option value={MINE} disabled={!mineTakesIt}>
              {hosted ? 'Library only' : 'Library only (this device)'}
            </option>
            {libraries.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            <option value={NEW}>New playlist…</option>
          </select>
          {hosted && target === NEW && <p className="text-xs text-muted-foreground">Only you see a new playlist until you change that on it.</p>}
          {!mineTakesIt && <p className="text-xs text-muted-foreground">On the PC’s Sang a Drive folder goes in a playlist.</p>}
        </div>
        {target === NEW && (
          <Input placeholder="Playlist name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={40} aria-label="Playlist name" />
        )}
        {error && (
          <p role="alert" className="rounded-xl border border-[var(--bad)]/30 bg-[var(--bad-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--bad)]">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={!ready || busy}>
          <Plus className="h-4 w-4" /> {busy ? 'Adding…' : 'Add'}
        </Button>
      </form>
    </Sheet>
  );
}
