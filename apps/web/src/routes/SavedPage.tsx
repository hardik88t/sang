// Downloads, the way YouTube has them: what's on this device, playable offline,
// each with its ⋮ menu; then the device's space and how films are saved.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Download, Eraser, HardDrive, ListPlus, Play, Trash2, X } from 'lucide-react';
import { formatBytes, formatClock, type LibrarySource } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Card, Sheet, Switch } from '@/components/ui/primitives';
import { DATA_MODE_OPTIONS, effectiveDataMode, usePrefs } from '@/lib/prefs';
import { cleanupOldDownloads, listSavedFilms, removeSavedFilm, type SavedFilmEntry } from '@/lib/saver';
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
  const [prefs, setPref] = usePrefs();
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
  const removeAll = async () => {
    setDeletingAll(false);
    for (const entry of items) await removeSavedFilm(entry);
    toast.success('All downloads deleted');
    void load();
  };

  const handleCleanupOld = async () => {
    setCleaning(true);
    try {
      const removed = await cleanupOldDownloads(7);
      if (removed > 0) {
        toast.success(`Removed ${removed} film${removed === 1 ? '' : 's'} not watched in 7 days`);
        await load();
      } else {
        toast.info('Nothing older than 7 days');
      }
    } finally {
      setCleaning(false);
    }
  };

  const mode = DATA_MODE_OPTIONS.find((o) => o.value === effectiveDataMode(prefs));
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
    <div className="max-w-4xl space-y-6 px-0 pb-8 pt-5 sm:px-3 md:px-6">
      <div className="px-3 sm:px-0">
        <h1 className="text-[26px] font-bold leading-tight">Downloads</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {ready.length} {ready.length === 1 ? 'video' : 'videos'} on this device{quota ? ` · ${formatBytes(quota.usage)} used` : ''}
        </p>
      </div>

      {pending.length > 0 && (
        <section className="space-y-2 px-3 sm:px-0">
          <h2 className="text-sm font-semibold">Downloading <span className="font-normal text-muted-foreground">· {pending.length}</span></h2>
          <Card className="divide-y divide-border">
            {pending.map((d) => (
              <div key={d.movie} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{d.title}</div>
                  <div className={`text-xs ${d.state === 'error' ? 'text-[var(--warn)]' : 'text-muted-foreground'}`}>
                    {d.state === 'queued' ? 'Waiting' : d.state === 'downloading' ? `Downloading · ${d.pct}%` : d.state === 'paused' ? `Paused · ${d.pct}%` : d.error || 'Failed'}
                  </div>
                </div>
                <DownloadButton job={d.job} variant="row" />
                {(d.state === 'error' || d.state === 'paused') && (
                  <button type="button" onClick={() => cancelDownload(d.movie)} aria-label={d.state === 'paused' ? `Stop downloading ${d.title}` : `Dismiss ${d.title}`} title={d.state === 'paused' ? 'Stop' : 'Dismiss'} className="sang-icon-btn !h-8 !w-8 text-muted-foreground">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </Card>
        </section>
      )}

      {ready.length > 0 && <section>{ready.map(row)}</section>}

      {partial.length > 0 && (
        <section>
          <h2 className="px-3 text-sm font-semibold sm:px-0">Not finished <span className="font-normal text-muted-foreground">· {partial.length}</span></h2>
          <p className="mb-1 px-3 text-xs text-muted-foreground sm:px-0">Kept while you watched. Tap download to finish one now, or it finishes the next time you watch it.</p>
          {partial.map(row)}
        </section>
      )}

      {items.length === 0 && (
        <Card className="mx-3 p-6 text-center text-sm text-muted-foreground sm:mx-0">
          Nothing downloaded yet. Tap ⋮ on a Drive or PC film and choose Download. Films are also kept here while you watch them.
        </Card>
      )}

      <section className="mx-3 space-y-2 sm:mx-0">
        <h2 className="text-sm font-semibold">On this device</h2>
      <Card className="p-4 space-y-3">
        {quota && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium"><HardDrive className="h-3.5 w-3.5" /> {formatBytes(quota.usage)} used</span>
              <span className="text-muted-foreground">{formatBytes(Math.max(0, quota.quota - quota.usage))} free</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--chip)]">
              <div className="h-full rounded-full bg-[var(--link)]" style={{ width: `${Math.max(1, usedPct)}%` }} />
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
          <div className="min-w-0">
            <div className="font-medium">While you watch: {mode?.label}</div>
            <div className="text-xs text-muted-foreground">{mode?.desc(false)}</div>
          </div>
          <Link to="/settings" className="sang-chip-btn !h-8 !text-xs shrink-0">Change</Link>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <div>
            <div className="text-sm font-medium">Delete downloads not watched in 7 days</div>
            <div className="text-xs text-muted-foreground">Off unless you turn it on</div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={cleaning} onClick={() => void handleCleanupOld()}>
              <Eraser className="h-3.5 w-3.5" /> Now
            </Button>
            <Switch
              aria-label="Delete downloads not watched in 7 days, every time"
              checked={prefs.autoCleanDownloads}
              onCheckedChange={(on) => setPref('autoCleanDownloads', on)}
            />
          </div>
        </div>
      </Card>

        {items.length > 0 && (
          <Button variant="ghost" className="text-[var(--bad)]" onClick={() => setDeletingAll(true)}>
            <Trash2 className="h-4 w-4" /> Delete all downloads
          </Button>
        )}
      </section>

      <MenuSheet menu={menuFor && { title: menuFor.title, actions: actions(menuFor) }} onClose={() => setMenuFor(null)} />
      <SaveToPlaylistSheet item={saving} onClose={() => setSaving(null)} />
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
