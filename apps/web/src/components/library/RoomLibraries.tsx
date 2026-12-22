// Which playlists a room shares with the people in it. A private playlist of
// yours can be shared this way without anyone seeing it elsewhere. With none
// chosen, each person in the room sees only their own.
import { useQuery } from '@tanstack/react-query';
import { Check, FolderOpen, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { itemsOf, sourceOf } from '@/lib/media';
import { VisibilityIcon } from '@/components/Visibility';

export function RoomLibrariesPicker({
  value,
  onChange,
  disabled,
}: {
  value: string[] | null;
  onChange: (next: string[] | null) => void;
  disabled?: boolean;
}) {
  const { data, isLoading } = useQuery({ queryKey: ['libraries'], queryFn: () => api.libraries(), staleTime: 30_000 });
  const libraries = data?.libraries || [];
  const chosen = value?.length ? value : null;

  const row = (key: string, on: boolean, icon: ReactNode, title: ReactNode, sub: string, pick: () => void) => (
    <button
      key={key}
      type="button"
      role="checkbox"
      aria-checked={on}
      disabled={disabled}
      onClick={pick}
      className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer disabled:opacity-60 ${on ? 'bg-[var(--chip)]' : 'hover:bg-[var(--hover)]'}`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <b className="flex items-center gap-1.5 text-sm font-medium">{title}</b>
        <small className="block text-xs text-muted-foreground">{sub}</small>
      </span>
      {on && <Check className="h-4 w-4 shrink-0" />}
    </button>
  );

  return (
    <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
      {row('own', !chosen, <User className="h-[18px] w-[18px]" />, 'None', 'Each person here sees only their own Library', () => onChange(null))}
      {isLoading && <p className="px-3.5 py-2.5 text-xs text-muted-foreground">Loading playlists…</p>}
      {libraries.map((l) => {
        const on = Boolean(chosen?.includes(l.id));
        const n = sourceOf(l)?.count ?? itemsOf(l).length;
        return row(
          l.id,
          on,
          <FolderOpen className="h-[18px] w-[18px]" />,
          <>
            <span className="truncate">{l.name}</span>
            {l.visibility && <VisibilityIcon level={l.visibility} className="h-3 w-3 shrink-0 text-muted-foreground" />}
          </>,
          `${n} ${n === 1 ? 'video' : 'videos'}${l.by ? ` · by ${l.by}` : ''}`,
          () => {
            const next = on ? (chosen || []).filter((x) => x !== l.id) : [...(chosen || []), l.id];
            onChange(next.length ? next : null);
          },
        );
      })}
    </div>
  );
}
