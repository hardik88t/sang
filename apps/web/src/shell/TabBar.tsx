import { t } from '@sang/words';
import { Plus } from 'lucide-react';
import type { MouseEvent } from 'react';
import { cx, Link } from '@/ui';
import { PLACES, type Place } from './places.ts';

/** The bar at the bottom of a phone. Tapping the lit place again goes up, then to its first page. */
export function TabBar({
  place,
  path,
  badge,
  onAdd,
}: {
  place: Place | null;
  path: string;
  badge?: Partial<Record<Place, boolean>>;
  onAdd: () => void;
}) {
  const again = (href: string) => (e: MouseEvent) => {
    if (path === href || window.scrollY > 0) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };
  const tab = (p: (typeof PLACES)[number]) => {
    const on = p.id === place;
    return (
      <li key={p.id} className="flex-1">
        <Link
          href={p.href}
          aria-current={on ? 'page' : undefined}
          onClick={on ? again(p.href) : undefined}
          className={cx(
            'flex h-(--tabs-h) flex-col items-center justify-center gap-0.5 font-semibold text-micro -outline-offset-4',
            on ? 'text-text' : 'text-muted',
          )}
        >
          <span className="relative">
            <p.icon
              size={24}
              aria-hidden
              strokeWidth={on ? 2.25 : 1.75}
              className={on ? 'text-accent-text' : undefined}
            />
            {badge?.[p.id] && (
              <span className="-top-0.5 -right-1 absolute size-2.5 rounded-full border-2 border-surface bg-accent-text" />
            )}
          </span>
          {t(p.label)}
        </Link>
      </li>
    );
  };
  return (
    <nav
      aria-label={t('Main')}
      className="fixed inset-x-0 bottom-0 z-30 border-line border-t bg-surface pr-(--safe-r) pb-(--safe-b) pl-(--safe-l) side:hidden"
    >
      <ul className="mx-auto flex max-w-lg px-1">
        {PLACES.slice(0, 2).map(tab)}
        <li className="flex flex-1 items-center justify-center">
          <button
            type="button"
            onClick={onAdd}
            aria-label={t('Play or add')}
            className="tap grid size-11 place-items-center rounded-full bg-raised transition-[scale] duration-(--press) active:scale-95 active:bg-pressed"
          >
            <Plus size={24} aria-hidden />
          </button>
        </li>
        {PLACES.slice(2).map(tab)}
      </ul>
    </nav>
  );
}
