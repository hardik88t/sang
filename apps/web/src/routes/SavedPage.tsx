// Downloads, the way YouTube has them: what's on this device, playable offline,
// each with its ⋮ menu; then the device's space and how films are saved.
import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Download, Eraser, FileDown, HardDrive, ListPlus, Pin, Play, Trash2, X } from 'lucide-react';
import { formatBytes, formatClock, type LibrarySource } from '@sang/core';
import { Button } from '@/components/ui/button';
import { PAGE, PageHead } from '@/components/PageHead';
import { SettingsRow, SettingsSection } from '@/components/SettingRows';
import { coverIcon } from '@/components/library/items';
import { Sheet } from '@/components/ui/primitives';
import { usePrefs } from '@/lib/prefs';
import { saveFilmAsFile } from '@/lib/copies';
import { tidyDownloads } from '@/lib/tidy';
import { SAVING_NOTE, TidyRow } from '@/components/TidyRow';
import { keepFilm, listSavedFilms, removeSavedFilm, type SavedFilmEntry } from '@/lib/saver';
import { cancelDownload, enqueueDownload, useDownloads, type DownloadJob } from '@/lib/downloads';
import { itemFromKey, useLibrary } from '@/lib/media';
import { DownloadButton } from '@/components/DownloadButton';
import { MediaRow } from '@/components/library/MediaRow';
import { MenuSheet, type MenuAction } from '@/components/library/MenuSheet';
import { SaveToPlaylistSheet } from '@/components/library/SaveToPlaylistSheet';
import { toast } from 'sonner';

// A picture for a saved film: Drive's thumbnail, or the PC's frame.
function thumbFor(it: SavedFilmEntry): string | null {
  const drive = /\/drive\/v3\/files\/([\w-]{20,})/.exec(it.path)?.[1] || /^drive:([\w-]{20,})/.exec(it.movie || '')?.[1];
  if (drive) return `https://drive.google.com/thumbnail?id=${drive}&sz=w480`;
  if (it.path.startsWith('/media/')) return `/thumb/${it.path.slice('/media/'.length)}`;
  return null;
}

export function SavedPage() {
  const navigate = useNavigate();
  const [prefs] = usePrefs();
  const [items, setItems] = useState<SavedFilmEntry[]>([]);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [menuFor, setMenuFor] = useState<SavedFilmEntry | null>(null);
  const [saving, setSaving] = useState<LibrarySource | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  const lib = useLibrary();
  const [cleaning, setCleaning] = useState(false);
  const downloads = useDownloads();

  const load = async () => {
    setItems(await listSavedFilms());
    const est = await navigator.storage?.estimate?.().catch(() => null);
    if (est && est.usage != null && est.quota != null) setQuota({ usage: est.usage, quota: est.quota });
  };

  // Listed again whenever a download finishes.
  useEffect(() => { void load(); }, [downloads.finished]);

  const remove = async (entry: SavedFilmEntry) => {
    await removeSavedFilm(entry);
    toast.success('Removed from this device');
    void load();
  };
  const keep = async (entry: SavedFilmEntry) => {
    await keepFilm(entry);
    toast.success(`“${entry.title}” stays until you delete it`);
    void load();
  };
  const removeAll = async () => {
    setDeletingAll(false);
    for (const entry of items) await removeSavedFilm(entry);
    toast.success('All downloads deleted');
    void load();
  };

  const handleCleanupOld = async () => {
    setCleaning(true);
    try {
      const removed = await tidyDownloads();
      if (removed > 0) {
        toast.success(`Removed ${removed} film${removed === 1 ? '' : 's'} not watched in 7 days`);
        await load();
      } else {
        toast.info('Nothing to delete right now');
      }
    } finally {
      setCleaning(false);
    }
  };

  const ready = items.filter((i) => i.pct >= 100);
  const partial = items.filter((i) => i.pct < 100);
  const usedPct = quota && quota.quota > 0 ? Math.min(100, (quota.usage / quota.quota) * 100) : 0;
  // Downloads waiting, running or failed (a film shows below too once its first piece is saved).
  const pending = [...downloads.items.values()].filter((d) => d.state !== 'done');
  // A partly saved film carries on from its saved address and version.
  const resumeJob = (it: SavedFilmEntry): DownloadJob | null =>
    it.source === 'cache' ? { movie: it.movie || it.path, title: it.title, src: it.path, ...(it.duration ? { duration: it.duration } : {}) } : null;

  const play = (it: SavedFilmEntry) => void navigate({ to: '/solo', search: { src: it.path, movie: it.movie || it.path, title: it.title } });
  const actions = (it: SavedFilmEntry): MenuAction[] => {
    const job = resumeJob(it);
    const item = it.movie ? itemFromKey(it.movie, it.title) : null;
    return [
      { label: 'Play', icon: Play, onClick: () => play(it) },
      ...(it.pct < 100 && job ? [{ label: 'Finish downloading', sub: `${it.pct}% is here`, icon: Download, onClick: () => enqueueDownload(job) }] : []),
      ...(item && lib.canManage ? [{ label: 'Save to playlist', icon: ListPlus, onClick: () => setSaving(item) }] : []),
      ...(it.pct >= 100 && !it.kept ? [{ label: 'Keep on this device', sub: 'Stays until you delete it, watched or not', icon: Pin, onClick: () => void keep(it) }] : []),
      ...(it.pct >= 100 ? [{ label: 'Save to device as a file', sub: 'Uses no internet. It takes the space twice until you delete it here', icon: FileDown, onClick: () => void saveFilmAsFile(it).then(() => toast.success(`Saving “${it.title}” to your device`), (e: Error) => toast.error(e.message)) }] : []),
      { label: 'Delete from downloads', sub: `Frees ${formatBytes(it.pct >= 100 ? it.size : (it.size * it.pct) / 100)} on this device`, icon: Trash2, danger: true, onClick: () => void remove(it) },
    ];
  };

  const row = (it: SavedFilmEntry) => {
    const thumb = thumbFor(it);
    return (
      <MediaRow
        key={it.name}
        name={it.title}
        sub={`${formatBytes(it.size)} · ${it.pct >= 100 ? 'Plays offline' : `${it.pct}% downloaded`}`}
        thumbs={thumb ? [thumb] : []}
        icon="film"
        badge={it.duration ? formatClock(it.duration) : undefined}
        pct={it.pct < 100 ? it.pct / 100 : 0}
        onOpen={() => play(it)}
        onMore={() => setMenuFor(it)}
        after={it.pct < 100 ? <DownloadButton job={resumeJob(it)} savedPct={it.pct} variant="row" /> : null}
      />
    );
  };

  return (
    <div className={PAGE}>
      <PageHead title="Downloads" sub={`${ready.length} ${ready.length === 1 ? 'video' : 'videos'} on this device${quota ? ` · ${formatBytes(quota.usage)} used` : ''}`} />

      {pending.length > 0 && (
        <SettingsSection title="Downloading">
          <div className="grid gap-x-4 xl:grid-cols-2">
            {pending.map((d) => {
              const item = itemFromKey(d.movie, d.title);
              return (
                <MediaRow
                  key={d.movie}
                  name={d.title}
                  sub={(
                    <span className={d.state === 'error' ? 'text-[var(--warn)]' : ''}>
                      {d.state === 'queued' ? 'Waiting' : d.state === 'downloading' ? `Downloading · ${d.pct}%` : d.state === 'paused' ? `Paused · ${d.pct}%` : d.error || 'It didn’t work'}
                    </span>
                  )}
                  thumbs={item?.thumb ? [item.thumb] : []}
                  icon={item ? coverIcon(item.type) : 'film'}
                  pct={d.pct / 100}
                  after={(
                    <>
                      <DownloadButton job={d.job} variant="row" />
                      {(d.state === 'error' || d.state === 'paused') && (
                        <button type="button" onClick={() => cancelDownload(d.movie)} aria-label={d.state === 'paused' ? `Stop downloading ${d.title}` : `Dismiss ${d.title}`} title={d.state === 'paused' ? 'Stop' : 'Dismiss'} className="sang-icon-btn text-muted-foreground">
                          <X className="h-5 w-5" />
                        </button>
                      )}
                    </>
                  )}
                />
              );
            })}
          </div>
        </SettingsSection>
      )}

      {ready.length > 0 && <div className="grid gap-x-4 xl:grid-cols-2">{ready.map(row)}</div>}

      {partial.length > 0 && (
        <SettingsSection title="Not finished" note="Kept while you watched. Tap download to finish one now, or it finishes the next time you watch it.">
          <div className="grid gap-x-4 xl:grid-cols-2">{partial.map(row)}</div>
        </SettingsSection>
      )}

      {items.length === 0 && pending.length === 0 && (
        <div className="mx-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:mx-0">
          Nothing downloaded yet. Tap ⋮ on a Drive or PC film and choose Download. Films are also kept here while you watch them.
        </div>
      )}

      <div className="max-w-[768px]">
        <SettingsSection title="On this device" note={SAVING_NOTE}>
          {quota && (
            <SettingsRow
              icon={HardDrive}
              name={`${formatBytes(quota.usage)} used`}
              sub={(
                <>
                  {formatBytes(Math.max(0, quota.quota - quota.usage))} free
                  <span className="mt-2 block h-1 overflow-hidden rounded-full bg-[var(--chip)]">
                    <span className="block h-full rounded-full bg-[var(--link)]" style={{ width: `${Math.max(1, usedPct)}%` }} />
                  </span>
                </>
              )}
            />
          )}
          <TidyRow />
          {items.length > 0 && (
            <>
              {!prefs.tidyDownloads && <SettingsRow icon={Eraser} name="Delete those now" sub={cleaning ? 'Looking…' : 'Films not watched in 7 days, except your own downloads'} onClick={() => { if (!cleaning) void handleCleanupOld(); }} />}
              <SettingsRow icon={Trash2} name="Delete all downloads" danger onClick={() => setDeletingAll(true)} />
            </>
          )}
        </SettingsSection>
      </div>

      <MenuSheet menu={menuFor && { title: menuFor.title, actions: actions(menuFor) }} onClose={() => setMenuFor(null)} />
      <SaveToPlaylistSheet items={saving && [saving]} onClose={() => setSaving(null)} />
      <Sheet open={deletingAll} onClose={() => setDeletingAll(false)} title="Delete all downloads?">
        <div className="space-y-4 px-5 pb-4">
          <p className="text-sm text-muted-foreground">They come off this device only. Your Library and playlists stay as they are.</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeletingAll(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void removeAll()}><Trash2 className="h-4 w-4" /> Delete</Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
