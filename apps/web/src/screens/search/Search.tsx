import { t } from '@sang/words';
import { ArrowUpRight, Film, Link2, ListVideo, Play, SearchX } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useRef } from 'react';
import {
  Button,
  cx,
  Emblem,
  Empty,
  Face,
  Heading,
  type Icon,
  Link,
  type Loaded,
  PageState,
  RowBones,
  SearchField,
  Sheet,
  Still,
} from '@/ui';

export interface Found {
  id: string;
  kind: 'room' | 'playlist' | 'video' | 'person' | 'do';
  title: string;
  sub?: ReactNode;
  href?: string;
  onSelect?: () => void;
  icon?: Icon;
  poster?: string | null;
}
export interface SearchProps {
  open: boolean;
  onClose: () => void;
  q: string;
  onQ: (q: string) => void;
  /** They pasted a link: a film can be played or kept at once, a link in Sang opened. */
  link?: { label: string; open: string; onOpen: () => void; onAdd?: () => void } | null;
  /** Shown before anything is typed: the last used. */
  recent: readonly Found[];
  of: Loaded<ReadonlyArray<{ title: string; items: readonly Found[] }>>;
}

const picture = (f: Found): ReactNode => {
  if (f.kind === 'room') return <Emblem name={f.title} size={40} />;
  if (f.kind === 'person') return <Face name={f.title} size={40} />;
  if (f.kind === 'video') return <Still title={f.title} src={f.poster} bare size="tiny" />;
  const IconOf = f.icon ?? (f.kind === 'playlist' ? ListVideo : f.kind === 'do' ? ArrowUpRight : Film);
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-field bg-raised text-muted">
      <IconOf size={20} aria-hidden />
    </span>
  );
};

/** One search for everything: rooms, playlists, videos, people, things to do, and pasted links.
    The arrow keys move through what was found while the cursor stays in the box. */
export function Search({ open, onClose, q, onQ, link, recent, of }: SearchProps) {
  const list = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...(list.current?.querySelectorAll<HTMLElement>('a,button') ?? [])];
    if (!all.length) return;
    e.preventDefault();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? (e.key === 'ArrowDown' ? 0 : all.length - 1) : at + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) e.currentTarget.querySelector('input')?.focus();
    else all[Math.min(next, all.length - 1)]?.focus();
  };
  const row = (f: Found) => {
    const look =
      'flex min-h-14 w-full items-center gap-3 rounded-field px-2 py-1.5 text-left mouse:hover:bg-raised focus-visible:bg-raised';
    const inside = (
      <>
        {picture(f)}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-label">{f.title}</span>
          {f.sub && <span className="block truncate text-muted text-small">{f.sub}</span>}
        </span>
      </>
    );
    return (
      <li key={`${f.kind}:${f.id}`}>
        {f.href ? (
          <Link href={f.href} onClick={onClose} className={look}>
            {inside}
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClose();
              f.onSelect?.();
            }}
            className={look}
          >
            {inside}
          </button>
        )}
      </li>
    );
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('Search')} tall>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys of the box and the list inside */}
      <div onKeyDown={move}>
        <SearchField
          autoFocus
          value={q}
          onValue={onQ}
          label={t('Films, rooms, people or a link')}
          className="sticky top-0 z-1 bg-surface pb-3"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing)
              (list.current?.querySelector('a,button') as HTMLElement | null)?.click();
          }}
        />
        <div ref={list}>
          {link ? (
            <div className="rounded-film bg-raised p-4">
              <p className="mb-3 flex items-center gap-2 font-semibold text-label">
                <Link2 size={18} aria-hidden className="text-muted" /> {link.label}
              </p>
              <div className="flex gap-2">
                <Button
                  look="main"
                  icon={Play}
                  onClick={() => {
                    onClose();
                    link.onOpen();
                  }}
                >
                  {link.open}
                </Button>
                {link.onAdd && (
                  <Button
                    look="raised"
                    onClick={() => {
                      onClose();
                      link.onAdd?.();
                    }}
                  >
                    {t('Add to Library')}
                  </Button>
                )}
              </div>
            </div>
          ) : !q.trim() ? (
            recent.length > 0 && <Group title={t('Lately')}>{recent.map(row)}</Group>
          ) : (
            <PageState of={of} skeleton={<RowBones n={5} />}>
              {(groups) =>
                groups.some((g) => g.items.length) ? (
                  groups
                    .filter((g) => g.items.length)
                    .map((g) => (
                      <Group key={g.title} title={g.title}>
                        {g.items.map(row)}
                      </Group>
                    ))
                ) : (
                  <Empty icon={SearchX} title={t('Nothing matches “{q}”', { q: q.trim() })}>
                    {t('Try fewer words. Links work here too.')}
                  </Empty>
                )
              }
            </PageState>
          )}
        </div>
      </div>
    </Sheet>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={cx('mb-4')}>
    <Heading>{title}</Heading>
    <ul className="-mx-2 -mt-2">{children}</ul>
  </section>
);
