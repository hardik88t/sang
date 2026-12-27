// The admin's page of film copies in Sang's own storage: what's there, how long
// each stays, and clearing it (worker/src/copies.js).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { StorageView, StoredCopy } from '@sang/core';
import { ArrowUpDown, Brush, CalendarDays, ChevronDown, Film, Infinity as Forever, Play, Pin, RefreshCw, Shrink, Square, Trash2, TriangleAlert, User, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { copyAge, copyStays, gb, fitsFor, sizeLine, spaceBy, isPinned, listCopies, peopleIn, SORTS, tidyLines, type CopySort } from '@/lib/storage';
import { MenuButton, MenuSheet, type MenuView } from '@/components/library/MenuSheet';
import { SettingsPageFrame, SettingsRow } from '@/components/SettingRows';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/primitives';

const KEY = ['admin-storage'];
const said = (e: unknown, otherwise: string) => toast.error(e instanceof ApiError ? e.message : otherwise);
const nameOf = (c: StoredCopy) => c.title;

export function StoragePage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [sort, setSort] = useState<CopySort>('new');
  const [by, setBy] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [sure, setSure] = useState<{ title: string; text: string; button: string; go: () => void; other?: string; otherGo?: () => void } | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => api.adminStorage(),
    retry: (n, e) => !(e instanceof ApiError) && n < 2,
    refetchInterval: (q) => (q.state.data?.copies.some((c) => c.state === 'copying' || c.state === 'converting' || c.shrinking !== undefined) ? 4_000 : 20_000),
  });
  const now = (view: StorageView) => {
    qc.setQueryData<StorageView>(KEY, view);
    void qc.invalidateQueries({ queryKey: ['admin-overview'] });
    void qc.invalidateQueries({ queryKey: ['libraries'] });
  };

  const act = useMutation({
    mutationFn: ({ id, what, keep, to, both }: { id: string; what: 'keep' | 'mine' | 'delete' | 'shrink'; keep?: 'week' | 'month' | 'forever'; to?: 0 | 2 | 3; both?: boolean; done: string }) => api.adminCopy(id, what, { ...(keep ? { for: keep } : {}), ...(to === undefined ? {} : { to }), ...(both ? { keep: true } : {}) }),
    onSuccess: (view, { done }) => { now(view); toast.success(done); },
    onError: (e) => said(e, 'That didn’t work. Try again.'),
  });
  const look = useQuery({ queryKey: ['admin-storage-tidy'], queryFn: () => api.adminTidyLook(), enabled: cleaning, gcTime: 0, staleTime: 0 });
  const tidy = useMutation({
    mutationFn: () => api.adminTidy(),
    onSuccess: (view) => { now(view); setCleaning(false); toast.success(`Cleaned up: ${gb(view.bytes)} back`); },
    onError: (e) => said(e, 'That didn’t work. Try again.'),
  });

  const back = (
    <span className="flex gap-2">
      <button type="button" className="sang-chip-btn" disabled={isFetching} onClick={() => void refetch()}><RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} /> Refresh</button>
      <Link to="/admin" className="sang-chip-btn">Admin</Link>
    </span>
  );
  if (isLoading) return <SettingsPageFrame title="Storage" sub="Loading…" action={back}>{null}</SettingsPageFrame>;
  if (error || !data) return <SettingsPageFrame title="Storage" sub={error instanceof ApiError ? error.message : 'Couldn’t load this. Check your connection.'} action={back}>{null}</SettingsPageFrame>;

  const people = peopleIn(data.copies);
  const who = by && people.includes(by) ? by : null;
  const shown = listCopies(data.copies, { sort, by: who, pinned });
  const full = data.used >= data.warn;

  const shrinkActions = (c: StoredCopy) => fitsFor(c).map((to) => ({
    label: `Make it fit in ${to} GB`,
    icon: Shrink,
    sub: to === 3 ? 'Looks better' : 'Takes less space',
    onClick: () => setSure({
      title: `Make it fit in ${to} GB?`,
      text: `${nameOf(c)} is ${gb(c.size)} now. Its picture and sound are made again, at 1080p or less, which can take an hour or more. Keep both adds a second, smaller copy. Replace deletes the ${gb(c.size)} file once the small one is made, and the picture can’t go back to how it was.`,
      button: 'Replace',
      go: () => act.mutate({ id: c.id, what: 'shrink', to, done: 'Making it smaller' }),
      ...(c.private ? {} : { other: 'Keep both', otherGo: () => act.mutate({ id: c.id, what: 'shrink', to, both: true, done: 'Making a smaller copy' }) }),
    }),
  }));
  const shrinkMenu = (c: StoredCopy) => setMenu({ title: nameOf(c), subtitle: `${sizeLine(c)} now`, actions: shrinkActions(c) });

  const copyMenu = (c: StoredCopy) => setMenu({
    title: nameOf(c),
    subtitle: `${sizeLine(c)} · ${copyStays(c)}`,
    actions: [
      ...(c.src ? [{ label: 'Play', icon: Play, onClick: () => void navigate({ to: '/solo', search: { src: c.src!, title: nameOf(c) } }) }] : []),
      ...shrinkActions(c),
      ...(c.shrinking !== undefined ? [{ label: 'Stop making it smaller', icon: Square, sub: 'The film stays as it is', onClick: () => act.mutate({ id: c.id, what: 'shrink', to: 0, done: 'Stopping' }) }] : []),
      ...(c.state === 'ready' || c.state === 'part' ? [
        { label: 'Keep a week from now', icon: CalendarDays, sub: 'Can go sooner if space runs low', onClick: () => act.mutate({ id: c.id, what: 'keep', keep: 'week', done: 'Kept for a week' }) },
        { label: 'Keep 30 days from now', icon: Pin, sub: 'Never cleared to make room', onClick: () => act.mutate({ id: c.id, what: 'keep', keep: 'month', done: 'Kept for 30 days' }) },
        ...(c.keep !== 'forever' ? [{ label: 'Keep forever', icon: Forever, sub: 'Until you delete it', onClick: () => act.mutate({ id: c.id, what: 'keep', keep: 'forever', done: 'Kept forever' }) }] : []),
      ] : []),
      ...(!c.private ? [{
        label: 'Only in my Library',
        icon: UserCheck,
        sub: 'Out of everyone else’s Library and playlists',
        onClick: () => setSure({ title: 'Keep it only for you?', text: `${nameOf(c)} goes from everyone else’s Library and playlists. You keep it, and its copy.`, button: 'Only for me', go: () => act.mutate({ id: c.id, what: 'mine', done: 'Only in your Library now' }) }),
      }] : []),
      {
        label: 'Delete',
        icon: Trash2,
        danger: true,
        sub: 'The copy, and the film from every Library',
        onClick: () => setSure({ title: `Delete ${nameOf(c)}?`, text: `Its copy goes, and the film goes from everyone’s Library and playlists, yours too.${c.playing ? ' Someone is watching it now, and it stops for them.' : ''} You get ${gb(c.bytes)} back.`, button: 'Delete', go: () => act.mutate({ id: c.id, what: 'delete', done: 'Deleted' }) }),
      },
    ],
  });

  const chip = (on: boolean) => `sang-chip-btn !h-8 !text-[13px] ${on ? 'on' : ''}`;
  const lines = look.data ? tidyLines(look.data) : [];

  return (
    <SettingsPageFrame title="Storage" sub="Copies of films that wouldn’t play from their own link." action={back}>
      <div className="mx-3 mt-4 rounded-xl bg-[var(--chip)] p-4 sm:mx-0">
        <div className="flex items-end gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[20px] font-bold leading-6 tabular-nums">{gb(data.used)}</div>
            <div className="text-[13px] text-muted-foreground">of {gb(data.limit)} · {data.copies.length} {data.copies.length === 1 ? 'copy' : 'copies'}</div>
          </div>
          <Button variant="secondary" onClick={() => setCleaning(true)}><Brush className="h-4 w-4" /> Clean up now</Button>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--chip-hover)]" role="progressbar" aria-label="Storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((data.used / data.limit) * 100)}>
          <div className={`h-full rounded-full ${full ? 'bg-[var(--warn)]' : 'bg-foreground'}`} style={{ width: `${Math.min(100, (data.used / data.limit) * 100)}%` }} />
        </div>
        {data.copies.length > 0 && (
          <p className="mt-3 text-[13px] leading-[18px] text-muted-foreground">
            {spaceBy(data.copies).map((p) => `${p.name} ${gb(p.bytes)} (${p.count})`).join(' · ')}
          </p>
        )}
        {full && (
          <p className="mt-3 flex gap-2 text-[13px] leading-[18px]">
            <TriangleAlert className="mt-px h-4 w-4 shrink-0 text-[var(--warn)]" />
            <span>{data.used >= data.limit ? 'It’s full, so no new copies are made.' : 'Nearly full. The oldest copies go first, even trusted people’s.'} What you keep for 30 days or forever stays.</span>
          </p>
        )}
      </div>

      {data.copies.length > 0 && (
        <div className="mt-4 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:px-0">
          <button type="button" className={`${chip(false)} shrink-0`} aria-haspopup="dialog" onClick={() => setMenu({ title: 'Sort', actions: SORTS.map(([v, label]) => ({ label, icon: ArrowUpDown, onClick: () => setSort(v) })) })}>
            <ArrowUpDown className="h-4 w-4" /> {SORTS.find(([v]) => v === sort)![1]}
          </button>
          <button type="button" className={`${chip(Boolean(who))} shrink-0`} aria-haspopup="dialog" onClick={() => setMenu({ title: 'Added by', actions: [{ label: 'Everyone', icon: User, onClick: () => setBy(null) }, ...people.map((p) => ({ label: p, icon: User, onClick: () => setBy(p) }))] })}>
            {who || 'Added by everyone'} <ChevronDown className="h-4 w-4" />
          </button>
          <button type="button" className={`${chip(pinned)} shrink-0`} aria-pressed={pinned} onClick={() => setPinned((v) => !v)}><Pin className="h-4 w-4" /> Pinned</button>
        </div>
      )}

      <div className="mt-2">
        {data.copies.length === 0 && <p className="mx-3 py-4 text-sm text-muted-foreground sm:mx-0">No copies. Films play straight from their links, and one is copied only when its link won’t play or someone asks.</p>}
        {data.copies.length > 0 && shown.length === 0 && <p className="mx-3 py-4 text-sm text-muted-foreground sm:mx-0">Nothing here with these picks.</p>}
        {shown.map((c) => (
          <SettingsRow
            key={c.id}
            icon={isPinned(c) ? Pin : Film}
            name={<span className="line-clamp-2 break-words">{nameOf(c)}</span>}
            sub={(
              <>
                <span className="block tabular-nums">{sizeLine(c)} · {copyAge(c)} · {copyStays(c)}</span>
                <span className="block">{c.by || 'An account that’s gone'}{c.trusted ? ' (trusted)' : ''}{c.people > 1 ? ` · in ${c.people} Libraries` : ''}{c.playing ? ' · Playing lately' : ''}</span>
                {(c.zip || c.kind === 'zip') && <span className="block">{c.kind === 'zip' ? 'A whole zip' : `From the zip ${c.zip}`}</span>}
                {c.private && <span className="block">Private to {c.by || 'its owner'}</span>}
                {c.error && <span className="block">{c.error}</span>}
              </>
            )}
          >
            {fitsFor(c).length > 0 && (
              <button type="button" className="sang-chip-btn !h-8 !text-[13px] shrink-0" aria-haspopup="dialog" aria-label={`Make ${nameOf(c)} smaller`} onClick={() => shrinkMenu(c)}><Shrink className="h-4 w-4" /> Shrink</button>
            )}
            <MenuButton name={nameOf(c)} onClick={() => copyMenu(c)} className="-mr-2" />
          </SettingsRow>
        ))}
      </div>

      <MenuSheet menu={menu} onClose={() => setMenu(null)} />
      <Sheet open={cleaning} onClose={() => setCleaning(false)} title="Clean up now">
        <div className="space-y-4 px-5 pb-4">
          {look.isFetching && <p className="text-sm text-muted-foreground">Looking…</p>}
          {!look.isFetching && look.error && <p className="text-sm text-muted-foreground">Couldn’t look. Close this and try again.</p>}
          {!look.isFetching && look.data && lines.length === 0 && <p className="text-sm text-muted-foreground">Nothing to clean up. Every copy is in use or still has time left.</p>}
          {!look.isFetching && lines.length > 0 && (
            <>
              <ul className="space-y-2 text-[15px]">
                {lines.map((l) => <li key={l.what} className="flex justify-between gap-4"><span>{l.line}</span><span className="shrink-0 tabular-nums text-muted-foreground">{l.size}</span></li>)}
                <li className="flex justify-between gap-4 border-t border-border pt-2 font-semibold"><span>You get back</span><span className="shrink-0 tabular-nums">{gb(look.data!.bytes)}</span></li>
              </ul>
              <p className="text-[13px] leading-[18px] text-muted-foreground">Films stay in people’s Libraries. Pinned copies and ones being watched stay too.</p>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCleaning(false)}>{lines.length ? 'Cancel' : 'Close'}</Button>
            {!look.isFetching && lines.length > 0 && <Button variant="destructive" disabled={tidy.isPending} onClick={() => tidy.mutate()}><Brush className="h-4 w-4" /> {tidy.isPending ? 'Cleaning up…' : 'Clean up'}</Button>}
          </div>
        </div>
      </Sheet>
      <Sheet open={Boolean(sure)} onClose={() => setSure(null)} title={sure?.title}>
        <div className="space-y-4 px-5 pb-4">
          <p className="text-sm text-muted-foreground">{sure?.text}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSure(null)}>Cancel</Button>
            {sure?.other && <Button onClick={() => { sure.otherGo?.(); setSure(null); }}>{sure.other}</Button>}
            <Button variant="destructive" onClick={() => { sure?.go(); setSure(null); }}>{sure?.button}</Button>
          </div>
        </div>
      </Sheet>
    </SettingsPageFrame>
  );
}
