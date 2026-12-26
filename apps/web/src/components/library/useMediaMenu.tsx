// What a video's ⋮ menu offers, the same wherever it's listed, and the sheets
// those actions open.
import { useState } from 'react';
import { Archive, CircleCheckBig, Download, ExternalLink, Eye, EyeOff, FileDown, History, ListMinus, ListPlus, Pencil, Play, Trash2, Wand2, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatBytes, type LibrarySource, type LibrarySummary, type MoviesResponse } from '@sang/core';
import { api } from '@/lib/api';
import { cancelDownload, downloadsSupported, enqueueDownload, useDownloads, type DownloadJob } from '@/lib/downloads';
import { copySaid, isMaking, saveCopyAsFile } from '@/lib/copies';
import { isFolder, itemsOf, playKey, refOf, sourceOf, type LibraryActions } from '@/lib/media';
import { LEVEL_LABEL, shareLink, VisibilityIcon, VisibilitySheet } from '@/components/Visibility';
import type { MenuAction, MenuView } from './MenuSheet';
import { MenuSheet } from './MenuSheet';
import { RenameSheet } from './RenameSheet';
import { SaveToPlaylistSheet } from './SaveToPlaylistSheet';

export interface RecentEntry {
  movie: string;
  pos: number;
  title?: string;
  duration?: number | null;
  at?: number;
}

export interface MenuFor {
  item: LibrarySource;
  /** The playlist it's listed in, when it is. */
  playlist?: LibrarySummary;
  /** Its place in Continue watching, when that's where it's listed. */
  recent?: RecentEntry;
  play?: () => void;
  /** A film on the PC browsers can't play yet: its name, to convert it. */
  convert?: string | null;
  job?: DownloadJob | null;
  savedPct?: number;
  /** Watched already? Left out where it can't be marked. */
  watched?: boolean;
  /** Start picking many, with this one. */
  select?: () => void;
}

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work');
const LevelIcon = { private: (p: object) => <VisibilityIcon level="private" {...p} />, unlisted: (p: object) => <VisibilityIcon level="unlisted" {...p} />, public: (p: object) => <VisibilityIcon level="public" {...p} /> };

/** The item in this person's own Library, when it's there. */
export const ownItem = (lib: Pick<LibraryActions, 'videos'>, s: LibrarySource) => lib.videos.find((v) => refOf(v) === refOf(s));

export function useMediaMenu(lib: LibraryActions) {
  const qc = useQueryClient();
  const downloads = useDownloads();
  const [open, setOpen] = useState<MenuFor | null>(null);
  const [saving, setSaving] = useState<LibrarySource | null>(null);
  const [renaming, setRenaming] = useState<LibrarySource | null>(null);
  const [levelFor, setLevelFor] = useState<string | null>(null);

  const attempt = async (go: () => Promise<unknown>, done?: string) => {
    try {
      await go();
      if (done) toast.success(done);
    } catch (e) {
      toast.error(errText(e));
    }
  };

  // Off Continue watching; the video stays in the Library.
  const forgetRecent = async (r: RecentEntry) => {
    const setRecent = (change: (list: RecentEntry[]) => RecentEntry[]) =>
      qc.setQueryData<MoviesResponse>(['movies'], (d) => (d ? { ...d, recent: change(d.recent as RecentEntry[]) } : d));
    const putBack = () => setRecent((list) => [...list.filter((x) => x.movie !== r.movie), r].sort((a, b) => (b.at || 0) - (a.at || 0)));
    await qc.cancelQueries({ queryKey: ['movies'] });      // an answer on its way would still list it
    setRecent((list) => list.filter((x) => x.movie !== r.movie));
    try {
      await api.forgetProgress(r.movie);
    } catch {
      putBack();
      toast.error('Couldn’t remove it. Check your connection and try again.');
      return;
    }
    toast('Removed from history', {
      action: {
        label: 'Undo',
        onClick: () => {
          putBack();
          void api
            .restoreProgress({ movie: r.movie, title: r.title, pos: r.pos, duration: r.duration || undefined, at: r.at })
            .then(() => qc.invalidateQueries({ queryKey: ['movies'] }));
        },
      },
    });
  };

  // Out of one playlist, with Undo (back in its place).
  const takeOut = async (l: LibrarySummary, s: LibrarySource) => {
    const at = itemsOf(l).findIndex((x) => refOf(x) === refOf(s));
    await lib.takeOut(l, s);
    toast(`Removed from ${l.name}`, {
      action: {
        label: 'Undo',
        onClick: () => void attempt(async () => {
          if (at < 0) lib.refresh(await api.updateLibrary(l.id, { show: [playKey(s) || ''] }));   // it was there through its folder
          else await lib.saveTo(l, s);
          const it = (qc.getQueryData(['libraries']) as LibraryActions['data'])?.libraries.find((x) => x.id === l.id);
          const back = at >= 0 && it && lib.inPlaylist(it, s);
          if (back && at >= 0) lib.refresh(await api.updateLibrary(l.id, { move: { media: back.mediaId || back.key || '', to: at } }));
        }),
      },
    });
  };

  const menuFor = (m: MenuFor): MenuView => {
    const { item, playlist, recent, job } = m;
    const own = ownItem(lib, item);
    const folder = isFolder(item);
    const dl = job ? downloads.items.get(job.movie) : undefined;
    const busy = dl?.state === 'downloading' || dl?.state === 'queued';
    const lists = own ? lib.own.filter((l) => lib.inPlaylist(l, own)) : [];
    const actions: MenuAction[] = [];
    if (m.play) actions.push({ label: 'Play', icon: Play, onClick: m.play });
    if (m.convert) actions.push({ label: 'Convert it to play', sub: 'The PC makes a copy browsers can play', icon: Wand2, onClick: () => void attempt(async () => { await api.convertMovie(m.convert!); void qc.invalidateQueries({ queryKey: ['movies'] }); }, 'It’s in the queue to convert') });
    if (lib.canManage && !folder) {
      actions.push({ label: 'Save to playlist', icon: ListPlus, onClick: () => setSaving(own || item) });
    }
    if (own && !folder && own.type !== 'film') actions.push({ label: 'Rename', icon: Pencil, onClick: () => setRenaming(own) });
    if (m.watched !== undefined && playKey(item)) {
      const { watched } = m;
      actions.push({ label: watched ? 'Mark as not watched' : 'Mark as watched', icon: watched ? EyeOff : Eye, onClick: () => void attempt(() => lib.markWatched([item], !watched), watched ? 'Marked as not watched' : 'Marked as watched') });
    }
    if (m.select) actions.push({ label: 'Select', sub: 'Pick more videos, or hold one', icon: CircleCheckBig, onClick: m.select });
    if (job && downloadsSupported()) {
      if (busy) actions.push({ label: `Stop downloading (${dl?.pct || 0}%)`, icon: X, onClick: () => cancelDownload(job.movie) });
      else if ((m.savedPct || 0) < 100) actions.push({ label: dl?.state === 'paused' ? `Carry on downloading (${dl.pct}%)` : 'Download', icon: Download, onClick: () => enqueueDownload(job) });
    }
    // Sang's own copy, for a film whose link may stop (worker/src/copies.js).
    const { copy } = item;
    if (lib.copies && (item.type === 'link' || item.type === 'driveFile')) {
      if (!copy || copy.state === 'failed') {
        actions.push({ label: 'Save in Sang', sub: copy?.error || 'Sang keeps its own copy, so it plays even if the link stops', icon: Archive, onClick: () => void attempt(async () => { await api.saveCopy({ movie: playKey(item)!, title: item.name }); lib.refresh(); }, 'Sang is saving it') });
      } else if (copy.state === 'ready') actions.push({ label: 'Save to device as a file', sub: `From Sang’s copy${copy.size ? ` · ${formatBytes(copy.size)}` : ''}`, icon: FileDown, onClick: () => void attempt(() => saveCopyAsFile(copy), 'Saving it to your device') });
      else actions.push({ label: 'Save in Sang', sub: isMaking(copy) ? copySaid(copy) : `${copySaid(copy)}. Paste a new link to the same film to carry on`, icon: Archive, onClick: () => {} });
    }
    if (own?.visibility && own.mediaId && !own.lists?.length) {
      const level = own.visibility;
      actions.push({ label: `Who can see it: ${LEVEL_LABEL[level]}`, icon: LevelIcon[level] as unknown as MenuAction['icon'], onClick: () => setLevelFor(own.mediaId!) });
    }
    if (item.url && (item.type === 'youtube' || item.type === 'driveFile')) {
      actions.push({ label: item.type === 'youtube' ? 'Open on YouTube' : 'Open in Google Drive', icon: ExternalLink, onClick: () => window.open(item.url, '_blank', 'noopener') });
    }
    if (recent) actions.push({ label: 'Remove from history', sub: 'It stays in your Library', icon: History, onClick: () => void forgetRecent(recent) });
    if (playlist?.mine && !sourceOf(playlist)) {
      actions.push({ label: `Remove from ${playlist.name}`, sub: 'It stays in your Library', icon: ListMinus, onClick: () => void attempt(() => takeOut(playlist, item)) });
    }
    if (own && !playlist && own.type !== 'film') {
      const where = lists.length ? `Also from ${lists.length === 1 ? lists[0]!.name : `${lists.length} playlists`}${playKey(own) ? ' and your history' : ''}` : playKey(own) ? 'And from your history' : undefined;
      actions.push({ label: 'Remove from Library', sub: where, icon: Trash2, danger: true, onClick: () => void attempt(() => lib.remove(own), 'Removed from your Library') });
    }
    if (item.owned === false && item.visibility === 'unlisted' && item.mediaId) {
      actions.push({ label: 'Take off my list', sub: 'Its link puts it back', icon: X, onClick: () => void attempt(async () => lib.refresh(await api.forgetShared('media', item.mediaId!))) });
    }
    return { title: item.name || 'Video', actions };
  };

  const level = levelFor ? lib.videos.find((v) => v.mediaId === levelFor) : undefined;
  const sheets = (
    <>
      <MenuSheet menu={open && menuFor(open)} onClose={() => setOpen(null)} />
      <SaveToPlaylistSheet items={saving && [saving]} onClose={() => setSaving(null)} />
      <RenameSheet item={renaming} onClose={() => setRenaming(null)} onRename={lib.rename} />
      <VisibilitySheet
        open={Boolean(level?.visibility)}
        onClose={() => setLevelFor(null)}
        kind="media"
        name={level?.name}
        value={level?.visibility ?? 'private'}
        {...(level?.share ? { link: shareLink(level.share) } : {})}
        onChange={async (visibility) => levelFor && lib.refresh(await api.setMediaVisibility(levelFor, visibility))}
      />
    </>
  );
  return { openMenu: setOpen, menuFor, save: setSaving, sheets };
}
