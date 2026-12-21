import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { HardDrive, Play, Sparkles, Trash2 } from 'lucide-react';
import { formatBytes } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Badge, Card, Switch } from '@/components/ui/primitives';
import { DATA_MODE_OPTIONS, deviceSaveData, effectiveDataMode, usePrefs } from '@/lib/prefs';
import { cleanupOldDownloads, listSavedFilms, removeSavedFilm, type SavedFilmEntry } from '@/lib/saver';
import { toast } from 'sonner';

export function SavedPage() {
  const navigate = useNavigate();
  const [prefs, setPref] = usePrefs();
  const [items, setItems] = useState<SavedFilmEntry[]>([]);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const load = async () => {
    setItems(await listSavedFilms());
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate().catch(() => null);
      if (est && est.usage != null && est.quota != null) {
        setQuota({ usage: est.usage, quota: est.quota });
      }
    }
  };

  useEffect(() => { void load(); }, []);

  const remove = async (entry: SavedFilmEntry) => {
    if (armed !== entry.name) {
      setArmed(entry.name);
      setTimeout(() => setArmed((v) => (v === entry.name ? null : v)), 3500);
      return;
    }
    await removeSavedFilm(entry);
    setArmed(null);
    toast.success('Removed saved copy');
    void load();
  };

  const handleCleanupOld = async () => {
    setCleaning(true);
    try {
      const removed = await cleanupOldDownloads(7);
      if (removed > 0) {
        toast.success(`Cleaned up ${removed} download${removed === 1 ? '' : 's'} older than 7 days`);
        await load();
      } else {
        toast.info('No downloads older than 7 days to clean up');
      }
    } finally {
      setCleaning(false);
    }
  };

  const activeMode = effectiveDataMode(prefs);

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-3xl">
      <div>
        <h1 className="text-lg font-bold tracking-tight">Saved on this device</h1>
        <p className="text-xs text-muted-foreground">
          Videos cached while you watch or explicitly downloaded — instant seeking and 100% offline solo playback. Past downloads are always kept unless you clean them up.
        </p>
      </div>

      {/* Data & Smart Buffer Mode */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">Data &amp; Offline Saving</div>
          <Badge variant={activeMode === 'full' ? 'success' : activeMode === 'buffer' ? 'warn' : 'default'}>
            Active: {activeMode === 'full' ? 'Save full film' : activeMode === 'buffer' ? 'Smart buffer' : 'Stream only'}
          </Badge>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {DATA_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPref('dataMode', opt.value)}
              className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                prefs.dataMode === opt.value ? 'border-foreground bg-[var(--chip)]' : 'border-border hover:bg-[var(--hover)]'
              }`}
            >
              <div className="text-xs font-semibold">{opt.label}</div>
              <div className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{opt.desc(deviceSaveData())}</div>
            </button>
          ))}
        </div>
      </Card>

      {/* Space Cleanup Controls */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Storage cleanup</div>
            <div className="text-xs text-muted-foreground">
              Free space from videos you haven’t watched in over 7 days.
            </div>
          </div>
          <Button size="sm" variant="secondary" disabled={cleaning} onClick={() => void handleCleanupOld()}>
            <Sparkles className="h-3.5 w-3.5" /> Clean up 7+ day old
          </Button>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <div>
            <div className="text-xs font-semibold">Auto-clean 7+ day old downloads</div>
            <div className="text-[11px] text-muted-foreground">Off by default so past downloads stay saved</div>
          </div>
          <Switch
            aria-label="Auto-clean 7+ day old downloads"
            checked={prefs.autoCleanDownloads}
            onCheckedChange={(on) => setPref('autoCleanDownloads', on)}
          />
        </div>
      </Card>

      {/* Saved List */}
      <div className="space-y-2">
        {items.map((it) => (
          <Card key={it.name} className="p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{it.title}</div>
              <div className="text-xs text-muted-foreground">
                {formatBytes(it.size)} · {it.pct >= 100 ? '✓ Saved offline' : `${it.pct}% saved`}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void navigate({
                    to: '/solo',
                    search: { src: it.path, movie: it.movie || it.path, title: it.title },
                  })
                }
              >
                <Play className="h-3.5 w-3.5" /> Play
              </Button>
              <Button size="sm" variant="destructive" onClick={() => void remove(it)}>
                <Trash2 className="h-3.5 w-3.5" />
                {armed === it.name ? 'Sure?' : 'Delete'}
              </Button>
            </div>
          </Card>
        ))}

        {items.length === 0 && (
          <Card className="p-6 text-center text-sm text-muted-foreground">
            No films saved on this device yet. Play any film or tap Download inside a watch room and it saves automatically.
          </Card>
        )}
      </div>

      {quota && (
        <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
          <span className="flex items-center gap-1.5"><HardDrive className="h-3.5 w-3.5" /> Used: {formatBytes(quota.usage)}</span>
          <span>Free: {formatBytes(Math.max(0, quota.quota - quota.usage))}</span>
        </div>
      )}
    </div>
  );
}
