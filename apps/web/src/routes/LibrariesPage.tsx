import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Cloud, ExternalLink, Folder, FolderOpen, Link2, Pencil, Plus, RefreshCw, Trash2, Youtube, X } from 'lucide-react';
import type { LibrariesResponse, LibrarySource } from '@sang/core';
import { api, ApiError } from '@/lib/api';
import { useMyMedia } from '@/lib/media';
import { Button } from '@/components/ui/button';
import { Card, Input } from '@/components/ui/primitives';
import { toast } from 'sonner';

const MINE = '@mine';
const NEW = '@new';

export function itemLabel(s: LibrarySource): string {
  switch (s.type) {
    case 'drive': return s.count == null ? 'Drive folder' : `Drive folder · ${s.count} ${s.count === 1 ? 'video' : 'videos'}`;
    case 'driveFile': return 'Drive video';
    case 'youtube': return 'YouTube';
    case 'link': return 'Video link';
    case 'folder': return s.missing ? 'PC folder · missing' : `PC folder${s.where ? ` · ${s.where}` : ''}`;
    default: return 'Item';
  }
}

export function ItemIcon({ type, className = 'h-4 w-4' }: { type?: string; className?: string }) {
  if (type === 'drive') return <FolderOpen className={className} />;
  if (type === 'driveFile') return <Cloud className={className} />;
  if (type === 'youtube') return <Youtube className={className} />;
  if (type === 'folder') return <Folder className={className} />;
  return <Link2 className={className} />;
}

const errText = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback);

export function LibrariesPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['libraries'], queryFn: () => api.libraries() });
  const mine = useMyMedia();
  const libraries = data?.libraries || [];
  const manageable = libraries.filter((l) => l.mine);

  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState<string>(MINE);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);

  const refresh = (next?: LibrariesResponse) => {
    if (next) qc.setQueryData(['libraries'], next);
    void qc.invalidateQueries({ queryKey: ['libraries'] });
    void qc.invalidateQueries({ queryKey: ['movies'] });
  };

  const arm = (key: string, go: () => void) => {
    if (armed !== key) {
      setArmed(key);
      setTimeout(() => setArmed((v) => (v === key ? null : v)), 3500);
      return;
    }
    setArmed(null);
    go();
  };

  const addMut = useMutation({
    mutationFn: async () => {
      const add = { link: link.trim(), ...(title.trim() ? { title: title.trim() } : {}) };
      if (target === MINE) return mine.add(add.link, add.title);
      if (target === NEW) return refresh(await api.createLibrary({ name: newName.trim() || 'New library', add }));
      return refresh(await api.updateLibrary(target, { add }));
    },
    onSuccess: () => {
      toast.success(target === MINE ? 'Added to Your media' : target === NEW ? 'Library made' : 'Added to the library');
      setLink('');
      setTitle('');
      setNewName('');
    },
    onError: (e) => toast.error(errText(e, 'Couldn’t add that')),
  });

  const libMut = useMutation({
    mutationFn: async (fn: () => Promise<LibrariesResponse>) => refresh(await fn()),
    onError: (e) => toast.error(errText(e, 'That didn’t work')),
  });

  const moveToLibrary = (m: LibrarySource, libId: string) => {
    libMut.mutate(async () => {
      const next = await api.updateLibrary(libId, mine.hosted && m.mediaId ? { add: { media: m.mediaId } } : { add: { link: m.url || m.id || '', title: m.name } });
      if (!mine.hosted) await mine.remove(m);
      toast.success('Moved to the library');
      return next;
    });
  };

  const canAdd = Boolean(data?.canManage) && link.trim().length > 0 && (target !== NEW || newName.trim().length > 0);

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-3xl">
      <div>
        <h1 className="text-lg font-bold tracking-tight">Libraries</h1>
        <p className="text-xs text-muted-foreground">
          Put Drive folders, Drive videos, YouTube videos and any video links together. Each room can use some libraries, or all of them.
        </p>
      </div>

      {data?.canManage && (
        <Card className="p-4 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Add</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canAdd) addMut.mutate();
            }}
            className="space-y-2.5"
          >
            <Input
              placeholder="Paste a link: Drive folder or video, YouTube, or a video link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              inputMode="url"
            />
            <Input placeholder="Name (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-muted-foreground" htmlFor="add-target">Add to</label>
              <select
                id="add-target"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="h-9 rounded-lg border border-[var(--input-line)] bg-[var(--input)] px-2.5 text-sm text-foreground"
              >
                <option value={MINE}>Your media (only you)</option>
                {manageable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                <option value={NEW}>New library…</option>
              </select>
              {target === NEW && (
                <Input
                  className="h-9 w-48"
                  placeholder="Library name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={40}
                />
              )}
              <span className="flex-1" />
              <Button type="submit" size="sm" disabled={!canAdd || addMut.isPending}>
                <Plus className="h-4 w-4" /> {addMut.isPending ? 'Adding…' : 'Add'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Your media */}
      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Your media</h2>
          <span className="text-[11px] text-muted-foreground">{mine.hosted ? 'Only you see these' : 'Kept on this device'}</span>
        </div>
        {mine.media.length === 0 ? (
          <p className="text-xs text-muted-foreground">Links you add without a library show up here.</p>
        ) : (
          <Card className="divide-y divide-border">
            {mine.media.map((m) => (
              <div key={m.key} className="flex items-center gap-3 px-3 py-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--chip)]"><ItemIcon type={m.type} /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{m.name}</div>
                  <div className="text-[11px] text-muted-foreground">{itemLabel(m)}</div>
                </div>
                {manageable.length > 0 && (
                  <select
                    aria-label={`Move ${m.name} to a library`}
                    value=""
                    onChange={(e) => e.target.value && moveToLibrary(m, e.target.value)}
                    className="h-8 max-w-36 rounded-lg border border-[var(--input-line)] bg-[var(--input)] px-2 text-xs text-foreground"
                  >
                    <option value="">Move to…</option>
                    {manageable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => arm(`mine:${m.key}`, () => void mine.remove(m).catch((e) => toast.error(errText(e, 'Couldn’t remove it'))))}
                  aria-label={`Remove ${m.name}`}
                  className="sang-icon-btn !h-8 !w-8 text-muted-foreground"
                >
                  {armed === `mine:${m.key}` ? <Check className="h-4 w-4 text-[var(--bad)]" /> : <X className="h-4 w-4" />}
                </button>
              </div>
            ))}
          </Card>
        )}
      </section>

      {isLoading && <p className="text-sm text-muted-foreground">Loading libraries…</p>}

      {libraries.map((lib) => {
        const items = lib.items || (Array.isArray(lib.sources) ? lib.sources : []);
        return (
          <section key={lib.id} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              {renaming?.id === lib.id ? (
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = renaming.name.trim();
                    if (!name) return;
                    libMut.mutate(() => api.updateLibrary(lib.id, { name }));
                    setRenaming(null);
                  }}
                >
                  <Input className="h-8 w-52" autoFocus value={renaming.name} maxLength={40} onChange={(e) => setRenaming({ id: lib.id, name: e.target.value })} />
                  <Button type="submit" size="sm">Save</Button>
                  <Button type="button" size="sm" variant="secondary" onClick={() => setRenaming(null)}>Cancel</Button>
                </form>
              ) : (
                <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                  <span className="truncate">{lib.name}</span>
                  <span className="font-normal text-muted-foreground">· {items.length} {items.length === 1 ? 'item' : 'items'}</span>
                  {lib.mine && (
                    <button type="button" onClick={() => setRenaming({ id: lib.id, name: lib.name })} aria-label={`Rename ${lib.name}`} className="sang-icon-btn !h-7 !w-7 text-muted-foreground">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </h2>
              )}
              <div className="flex shrink-0 items-center gap-1.5">
                {items.some((i) => i.type === 'drive') && (
                  <Button size="sm" variant="secondary" disabled={libMut.isPending} onClick={() => libMut.mutate(async () => { const r = await api.refreshLibrary(lib.id); toast.success('Drive folders listed again'); return r; })}>
                    <RefreshCw className="h-3.5 w-3.5" /> Refresh
                  </Button>
                )}
                {lib.mine && (
                  <Button size="sm" variant="destructive" onClick={() => arm(`lib:${lib.id}`, () => libMut.mutate(async () => { const r = await api.deleteLibrary(lib.id); toast.success('Library deleted'); return r; }))}>
                    <Trash2 className="h-3.5 w-3.5" /> {armed === `lib:${lib.id}` ? 'Sure?' : 'Delete'}
                  </Button>
                )}
              </div>
            </div>

            <Card className="divide-y divide-border">
              {items.length === 0 && <p className="px-3 py-3 text-xs text-muted-foreground">Nothing here yet. Paste a link above and pick this library.</p>}
              {items.map((s, idx) => {
                const key = s.key || s.mediaId || `${idx}`;
                return (
                  <div key={key} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--chip)]"><ItemIcon type={s.type} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{s.name || s.id}</div>
                      <div className="text-[11px] text-muted-foreground">{itemLabel(s)}</div>
                    </div>
                    {s.url && (
                      <a href={s.url} target="_blank" rel="noreferrer" aria-label={`Open ${s.name} at its source`} className="sang-icon-btn !h-8 !w-8 text-muted-foreground">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                    {lib.mine && (
                      <button
                        type="button"
                        onClick={() => arm(`item:${lib.id}:${key}`, () => libMut.mutate(() => api.updateLibrary(lib.id, { remove: s.mediaId || s.key || '' })))}
                        aria-label={`Remove ${s.name} from ${lib.name}`}
                        className="sang-icon-btn !h-8 !w-8 text-muted-foreground"
                      >
                        {armed === `item:${lib.id}:${key}` ? <Check className="h-4 w-4 text-[var(--bad)]" /> : <X className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                );
              })}
              {lib.mine && data?.folders && data.folders.length > 0 && (
                <div className="flex items-center gap-2 px-3 py-2">
                  <Folder className="h-4 w-4 text-muted-foreground" />
                  <select
                    aria-label={`Add a PC folder to ${lib.name}`}
                    value=""
                    onChange={(e) => e.target.value !== '' && libMut.mutate(() => api.updateLibrary(lib.id, { add: { folder: e.target.value === '.' ? '' : e.target.value } }))}
                    className="h-8 rounded-lg border border-[var(--input-line)] bg-[var(--input)] px-2 text-xs text-foreground"
                  >
                    <option value="">Add a PC folder…</option>
                    {data.folders.map((f) => <option key={f.id} value={f.id || '.'}>{f.name}</option>)}
                  </select>
                </div>
              )}
            </Card>
          </section>
        );
      })}

      {!isLoading && libraries.length === 0 && (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          No libraries yet. Paste a link above and pick “New library…”.
        </Card>
      )}
    </div>
  );
}
