import { type Phrase, t } from '@sang/words';
import { Download, HardDrive, ListVideo, Plus, Search, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, Emblem, Face, type Icon, Link, Mark, people, type RoomView } from '@/ui';
import { PLACES, type Place } from './places.ts';

export interface SidebarProps {
  path: string;
  place: Place | null;
  me: { name: string; note?: string; admin?: boolean };
  /** Live ones first, then the last used. The first six are shown. */
  rooms: readonly RoomView[];
  playlists: ReadonlyArray<{ id: string; name: string; href: string }>;
  downloading?: number;
  onAdd: () => void;
  onSearch: () => void;
}

const ITEM =
  'relative flex items-center gap-3 rounded-field px-3 text-label mouse:hover:bg-raised max-wide:mx-auto max-wide:size-12 max-wide:justify-center max-wide:px-0';
const WORDS = 'min-w-0 flex-1 truncate text-left max-wide:sr-only';

function Item({
  href,
  on,
  icon: IconOf,
  children,
  end,
}: {
  href: string;
  on?: boolean;
  icon: Icon;
  children: string;
  end?: ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        title={children}
        aria-current={on ? 'page' : undefined}
        className={cx(ITEM, 'h-10', on ? 'bg-raised font-semibold' : 'text-muted mouse:hover:text-text')}
      >
        <IconOf
          size={20}
          aria-hidden
          strokeWidth={on ? 2.25 : 1.75}
          className={cx('shrink-0', on && 'text-accent-text')}
        />
        <span className={WORDS}>{children}</span>
        {end}
      </Link>
    </li>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-5">
    <h2 className="mb-1 px-3 font-semibold text-faint text-micro max-wide:sr-only">{title}</h2>
    <ul className="space-y-0.5">{children}</ul>
  </section>
);

/** For who runs this Sang. */
const ADMIN: readonly { href: string; label: Phrase; icon: Icon }[] = [
  { href: '/admin', label: 'Admin', icon: ShieldCheck },
  { href: '/admin/storage', label: 'Storage', icon: HardDrive },
];

/** On anything wider than a phone: names from 1200 px, a rail of icons below that. */
export function Sidebar({ path, place, me, rooms, playlists, downloading, onAdd, onSearch }: SidebarProps) {
  // The last that begins like it: /admin/log is part of Admin, /admin/storage isn't.
  const shown = me.admin ? ADMIN.findLast((page) => path.startsWith(page.href)) : undefined;
  const isYou = place === 'you' && path !== '/you/downloads' && !shown;
  return (
    <nav
      aria-label={t('Main')}
      className="fixed inset-y-0 left-0 z-30 hidden w-(--side-w) flex-col border-line border-r bg-bg pt-[calc(20px+var(--safe-t))] pr-3 pb-[calc(12px+var(--safe-b))] pl-[calc(12px+var(--safe-l))] side:flex max-wide:pr-2 max-wide:pl-[calc(8px+var(--safe-l))] flat:pt-3 flat:pb-2"
    >
      <Link
        href="/"
        aria-label={t('Sang, home')}
        className="mx-3 mb-5 flex items-center gap-2.5 self-start rounded-chip font-voice text-title max-wide:mx-auto max-wide:self-center flat:hidden"
      >
        <Mark size={30} />
        <span className="max-wide:hidden">Sang</span>
      </Link>
      <div className="flex gap-2 max-wide:flex-col max-wide:items-center">
        <button
          type="button"
          onClick={onSearch}
          title={t('Search, or paste a link')}
          className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-raised px-3.5 text-label text-muted mouse:hover:bg-pressed max-wide:size-12 max-wide:flex-none max-wide:justify-center max-wide:px-0"
        >
          <Search size={18} aria-hidden className="shrink-0" />
          <span className={WORDS}>{t('Search')}</span>
          <kbd aria-hidden className="rounded-chip border border-edge/60 px-1.5 font-sans text-micro max-wide:hidden">
            /
          </kbd>
        </button>
        <button
          type="button"
          onClick={onAdd}
          aria-label={t('Play or add')}
          title={t('Play or add')}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-raised mouse:hover:bg-pressed max-wide:size-12"
        >
          <Plus size={20} aria-hidden />
        </button>
      </div>
      {/* Only this part moves, so You is always in sight. */}
      <div className="no-bar -mx-3 mt-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 max-wide:-mx-2 max-wide:px-2 flat:mt-2">
        <ul className="space-y-0.5">
          {PLACES.slice(0, 3).map((p) => (
            <Item key={p.id} href={p.href} on={p.id === place && (p.id !== 'rooms' || path === '/rooms')} icon={p.icon}>
              {t(p.label)}
            </Item>
          ))}
          <Item
            href="/you/downloads"
            on={path === '/you/downloads'}
            icon={Download}
            end={
              downloading ? (
                <span className="numbers text-micro max-wide:absolute max-wide:top-1 max-wide:right-1">
                  {downloading}
                </span>
              ) : null
            }
          >
            {t('Downloads')}
          </Item>
          {me.admin &&
            ADMIN.map((page) => (
              <Item key={page.href} href={page.href} on={page === shown} icon={page.icon}>
                {t(page.label)}
              </Item>
            ))}
        </ul>
        {rooms.length > 0 && (
          <Group title={t('Rooms')}>
            {rooms.slice(0, 6).map((r) => (
              <li key={r.id}>
                <Link
                  href={r.href}
                  title={r.here.length ? `${r.name}: ${people(r.here)}` : r.name}
                  className={cx(ITEM, 'h-10', r.here.length ? 'text-text' : 'text-muted mouse:hover:text-text')}
                >
                  <Emblem name={r.name} size={24} />
                  <span className={WORDS}>{r.name}</span>
                  {r.here.length > 0 && (
                    <span className="flex items-center gap-1.5 text-micro max-wide:absolute max-wide:top-2 max-wide:right-2">
                      <span aria-hidden className="live-dot" />
                      <span className="numbers max-wide:sr-only">{r.here.length}</span>
                      <span className="sr-only">{t('inside')}</span>
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </Group>
        )}
        {playlists.length > 0 && (
          <div className="max-wide:hidden">
            <Group title={t('Playlists')}>
              {playlists.slice(0, 12).map((p) => (
                <Item key={p.id} href={p.href} on={path === p.href} icon={ListVideo}>
                  {p.name}
                </Item>
              ))}
            </Group>
          </div>
        )}
      </div>
      <Link
        href="/you"
        aria-current={isYou ? 'page' : undefined}
        title={me.name}
        className={cx(ITEM, 'mt-3 h-13 shrink-0 flat:mt-2', isYou && 'bg-raised')}
      >
        <Face name={me.name} size={32} />
        <span className={WORDS}>
          <span className="block truncate font-semibold leading-tight">{me.name}</span>
          <span className="block truncate text-muted text-small leading-tight">
            {me.note ?? t('Settings and account')}
          </span>
        </span>
      </Link>
    </nav>
  );
}
