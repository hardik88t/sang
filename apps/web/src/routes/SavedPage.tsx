import { useEffect, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Eraser, HardDrive, Play, Trash2, X } from 'lucide-react';
import { formatBytes, formatClock, nameHue } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Card, Switch } from '@/components/ui/primitives';
import { DATA_MODE_OPTIONS, effectiveDataMode, usePrefs } from '@/lib/prefs';
import { cleanupOldDownloads, listSavedFilms, removeSavedFilm, type SavedFilmEntry } from '@/lib/saver';
import { cancelDownload, useDownloads, type DownloadJob } from '@/lib/downloads';
import { DownloadButton } from '@/components/DownloadButton';
import { toast } from 'sonner';

// A picture for a saved film: Drive's thumbnail, or the PC's frame.
function thumbFor(it: SavedFilmEntry): string | null {
  const drive = /\/drive\/v3\/files\/([\w-]{20,})/.exec(it.path)?.[1] || /^drive:([\w-]{20,})/.exec(it.movie || '')?.[1];
  if (drive) return `https://drive.google.com/thumbnail?id=${drive}&sz=w480`;
  if (it.path.startsWith('/media/')) return `/thumb/${it.path.slice('/media/'.length)}`;
  return null;
}

function SavedThumb({ it }: { it: SavedFilmEntry }) {
  const [broken, setBroken] = useState(false);
  const src = thumbFor(it);
  return (
    <div
      className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg sm:w-40"
      style={{ background: `linear-gradient(135deg, hsl(${nameHue(it.title)} 35% 26%), hsl(${nameHue(it.title) + 40} 40% 14%))` }}
    >
      {src && !broken && <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className="absolute inset-0 h-full w-full object-cover" />}
      {it.duration ? (
        <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[11px] font-medium tabular-nums text-white">{formatClock(it.duration)}</span>
      ) : null}
      {it.pct < 100 && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/30">
          <div className="h-full bg-[var(--bar)]" style={{ width: `${Math.max(3, it.pct)}%` }} />
        </div>
      )}
    </div>
  );
}

export function SavedPage() {
  const navigate = useNavigate();
  const [prefs, setPref] = usePrefs();
  const [items, setItems] = useState<SavedFilmEntry[]>([]);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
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
    if (armed !== entry.name) {
      setArmed(entry.name);
      setTimeout(() => setArmed((v) => (v === entry.name ? null : v)), 3500);
      return;
    }
    await removeSavedFilm(entry);
    setArmed(null);
    toast.success('Removed from this device');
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

  const row = (it: SavedFilmEntry) => (
    <div key={it.name} className="flex items-center gap-3 px-3 py-2.5">
      <SavedThumb it={it} />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 text-sm font-semibold">{it.title}</div>
        <div className="text-xs text-muted-foreground">
          {formatBytes(it.size)} · {it.pct >= 100 ? 'Plays offline' : `${it.pct}% saved`}
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void navigate({ to: '/solo', search: { src: it.path, movie: it.movie || it.path, title: it.title } })}
        >
          <Play className="h-3.5 w-3.5" /> Play
        </Button>
        {it.pct < 100 && <DownloadButton job={resumeJob(it)} savedPct={it.pct} variant="row" />}
        <Button size="sm" variant="ghost" className="text-[var(--bad)]" onClick={() => void remove(it)} aria-label={`Remove ${it.title} from this device`}>
          <Trash2 className="h-3.5 w-3.5" />
          {armed === it.name ? 'Sure?' : ''}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-3xl">
      <div>
        <h1 className="text-lg font-bold tracking-tight">Saved on this device</h1>
        <p className="text-xs text-muted-foreground">
          Films saved while you watch or with Download. They play with no connection, and you can share one to a room peer-to-peer.
        </p>
      </div>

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
            <div className="font-medium">Saving: {mode?.label}</div>
            <div className="text-xs text-muted-foreground">{mode?.desc(false)}</div>
          </div>
          <Link to="/settings" className="sang-chip-btn !h-8 !text-xs shrink-0">Change</Link>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <div>
            <div className="text-sm font-medium">Remove films not watched in 7 days</div>
            <div className="text-xs text-muted-foreground">Off unless you turn it on</div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={cleaning} onClick={() => void handleCleanupOld()}>
              <Eraser className="h-3.5 w-3.5" /> Now
            </Button>
            <Switch
              aria-label="Remove films not watched in 7 days, every time"
              checked={prefs.autoCleanDownloads}
              onCheckedChange={(on) => setPref('autoCleanDownloads', on)}
            />
          </div>
        </div>
      </Card>

      {pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Downloads <span className="font-normal text-muted-foreground">· {pending.length}</span></h2>
          <Card className="divide-y divide-border">
            {pending.map((d) => (
              <div key={d.movie} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{d.title}</div>
                  <div className={`text-xs ${d.state === 'error' ? 'text-[var(--warn)]' : 'text-muted-foreground'}`}>
                    {d.state === 'queued' ? 'Waiting' : d.state === 'downloading' ? `Downloading · ${d.pct}%` : d.error || 'Failed'}
                  </div>
                </div>
                <DownloadButton job={d.job} variant="row" />
                {d.state === 'error' && (
                  <button type="button" onClick={() => cancelDownload(d.movie)} aria-label={`Dismiss ${d.title}`} title="Dismiss" className="sang-icon-btn !h-8 !w-8 text-muted-foreground">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </Card>
        </section>
      )}

      {ready.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Ready offline <span className="font-normal text-muted-foreground">· {ready.length}</span></h2>
          <Card className="divide-y divide-border">{ready.map(row)}</Card>
        </section>
      )}

      {partial.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Partly saved <span className="font-normal text-muted-foreground">· {partial.length}</span></h2>
          <p className="text-xs text-muted-foreground">Tap download to finish one now, or it finishes the next time you watch it.</p>
          <Card className="divide-y divide-border">{partial.map(row)}</Card>
        </section>
      )}

      {items.length === 0 && (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          Nothing saved on this device yet. Films save while you watch, or tap Download on a film.
        </Card>
      )}
    </div>
  );
}
