// "Add link": paste a YouTube video or playlist, a Drive video or folder, or any
// video link; say what it looks like, where it goes, and the server's answer if
// it can't be added. A folder or a YouTube playlist becomes a playlist of its
// own. AddToLibrary.tsx is this sheet with the adding done for you.
import { useEffect, useState } from 'react';
import { Cloud, FileArchive, FolderOpen, Link2, ListVideo, Plus, Youtube } from 'lucide-react';
import type { LibrarySummary } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Input, Select, Sheet } from '@/components/ui/primitives';
import { sourceOf } from '@/lib/media';
import { linkKind, LINK_KIND_LABEL, playlistInLink, type LinkKind } from './linkKind';

export const MINE = '@mine';
export const NEW = '@new';

const KIND_ICON: Record<LinkKind, typeof Link2> = { drive_folder: FolderOpen, drive_file: Cloud, youtube: Youtube, youtube_playlist: ListVideo, zip: FileArchive, link: Link2 };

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
  const [whole, setWhole] = useState(false);   // a video's link that also names a playlist: take all of it
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLink('');
    setTitle('');
    setNewName('');
    setWhole(false);
    setError('');
    setTarget(initialTarget);
  }, [open, initialTarget]);

  const listLink = linkKind(link) === 'youtube' ? playlistInLink(link) : null;
  const wanted = listLink && whole ? listLink : link.trim();
  const kind = linkKind(wanted);
  const isSource = kind === 'drive_folder' || kind === 'youtube_playlist' || kind === 'zip';
  const own = libraries.filter((l) => !sourceOf(l));
  const into = isSource || (target !== NEW && !own.some((l) => l.id === target)) ? MINE : target;

  const ready = link.trim().length > 0 && (into !== NEW || newName.trim().length > 0);
  const Icon = kind ? KIND_ICON[kind] : Link2;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await onAdd({ link: wanted, ...(title.trim() ? { title: title.trim() } : {}), target: into, ...(into === NEW ? { newName: newName.trim() } : {}) });
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Couldn’t add that');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Add link" subtitle="A YouTube video or playlist, a Google Drive video or folder, or any video link">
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
          </p>
        )}
        {listLink && (
          <div role="radiogroup" aria-label="What to add" className="grid grid-cols-2 gap-2">
            {([[false, 'This video'], [true, 'The whole playlist']] as const).map(([v, label]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={whole === v}
                onClick={() => setWhole(v)}
                className={`h-10 rounded-xl text-sm font-medium cursor-pointer ${whole === v ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'bg-[var(--chip)] hover:bg-[var(--chip-hover)]'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <Input placeholder="Name (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-label="Name" />
        {isSource ? (
          <p className="text-xs text-muted-foreground">
            {kind === 'zip'
              ? 'It becomes a playlist of the videos in the zip. Sang reads them out of the zip link as they play, so the link has to stay up.'
              : `It becomes a playlist that keeps up with the ${kind === 'drive_folder' ? 'Drive folder' : 'YouTube playlist'}. You can save its videos to playlists of your own.`}
          </p>
        ) : (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="add-link-target">Save to playlist</label>
            <Select
              field
              id="add-link-target"
              value={into}
              onChange={(e) => setTarget(e.target.value)}
              className="w-full"
            >
              <option value={MINE}>{hosted ? 'Library only' : 'Library only (this device)'}</option>
              {own.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              <option value={NEW}>New playlist…</option>
            </Select>
            {hosted && into === NEW && <p className="text-xs text-muted-foreground">Only you see a new playlist until you change that on it.</p>}
          </div>
        )}
        {into === NEW && (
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
