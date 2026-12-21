import { useEffect, useState } from 'react';
import { HardDrive, Trash2 } from 'lucide-react';
import { formatBytes } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/primitives';
import { deviceSaveData, effectiveDataMode, usePrefs } from '@/lib/prefs';
import { toast } from 'sonner';

interface SavedItem {
  name: string;
  path: string;
  title: string;
  size: number;
  pct: number;
}

export function SavedPage() {
  const [prefs, setPref] = usePrefs();
  const [items, setItems] = useState<SavedItem[]>([]);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);

  const load = async () => {
    const F = window.SangFilms;
    if (F && window.caches) {
      const list = await F.list();
      const out: SavedItem[] = [];
      for (const f of list) {
        const cache = await caches.open(f.name);
        const count = await F.count(cache);
        const total = f.meta ? F.chunks(f.meta) : 0;
        const info = f.meta?.info as { title?: string } | undefined;
        out.push({
          name: f.name,
          path: f.path,
          title: info?.title || decodeURIComponent(f.path.split('/').pop() || 'Saved film'),
          size: f.meta?.size || 0,
          pct: total ? Math.round((count / total) * 100) : 0,
        });
      }
      setItems(out);
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate().catch(() => null);
      if (est && est.usage != null && est.quota != null) {
        setQuota({ usage: est.usage, quota: est.quota });
      }
    }
  };

  useEffect(() => { void load(); }, []);

  const remove = async (cacheName: string) => {
    if (armed !== cacheName) {
      setArmed(cacheName);
      setTimeout(() => setArmed((v) => (v === cacheName ? null : v)), 3500);
      return;
    }
    await caches.delete(cacheName);
    setArmed(null);
    toast.success('Removed saved copy');
    void load();
  };

  const activeMode = effectiveDataMode(prefs);

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-3xl">
      <div>
        <h1 className="text-lg font-bold tracking-tight">Saved on this device</h1>
        <p className="text-xs text-muted-foreground">
          Films cached in chunks while you watch — instant seeking and offline playback.
        </p>
      </div>

      {/* Data Usage Quick Bar */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">Data &amp; Download Mode</div>
          <Badge variant={activeMode === 'full' ? 'success' : activeMode === 'buffer' ? 'warn' : 'default'}>
            Active: {activeMode === 'full' ? 'Full offline' : activeMode === 'buffer' ? 'Buffer 20 MiB' : 'Stream only'}
          </Badge>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            ['auto', 'Auto', deviceSaveData() ? 'Data Saver → 20 MiB' : 'Full save'],
            ['full', 'Full offline', 'Save whole film'],
            ['buffer', 'Buffer 20 MiB', 'Save mobile data'],
            ['stream', 'Stream only', 'No caching'],
          ] as const).map(([val, title, sub]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPref('dataMode', val)}
              className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                prefs.dataMode === val ? 'border-foreground bg-[var(--chip)]' : 'border-border hover:bg-[var(--hover)]'
              }`}
            >
              <div className="text-xs font-semibold">{title}</div>
              <div className="text-[11px] text-muted-foreground">{sub}</div>
            </button>
          ))}
        </div>
      </Card>

      {/* Saved List */}
      <div className="space-y-2">
        {items.map((it) => (
          <Card key={it.name} className="p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{it.title}</div>
              <div className="text-xs text-muted-foreground">
                {formatBytes(it.size)} · {it.pct >= 100 ? '✓ Saved' : `${it.pct}% saved`}
              </div>
            </div>
            <Button size="sm" variant="destructive" onClick={() => void remove(it.name)}>
              <Trash2 className="h-3.5 w-3.5" />
              {armed === it.name ? 'Sure?' : 'Delete'}
            </Button>
          </Card>
        ))}

        {items.length === 0 && (
          <Card className="p-6 text-center text-sm text-muted-foreground">
            No films saved on this device yet. Play a film over HTTPS and it saves automatically.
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
