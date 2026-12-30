import { ChevronDown } from 'lucide-react';
import { type SelectHTMLAttributes, useLayoutEffect, useRef } from 'react';
import { cx } from './cx.ts';
import { Link } from './link.tsx';

/** Parts of a page. Each is an address, so Back, reload and sharing all work. */
export function TabLinks({
  label,
  tabs,
  current,
}: {
  label: string;
  tabs: ReadonlyArray<{ id: string; label: string; href: string; count?: number }>;
  current: string;
}) {
  // A phone shows some of them. The current one is always among those.
  const row = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another tab is a reason to look again
  useLayoutEffect(() => {
    const here = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (row.current && here)
      row.current.scrollLeft = here.offsetLeft - (row.current.clientWidth - here.offsetWidth) / 2;
  }, [current]);
  return (
    <nav
      ref={row}
      aria-label={label}
      className="no-bar relative -mx-(--edge-x) flex gap-1.5 overflow-x-auto px-(--edge-x) py-1"
    >
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? 'page' : undefined}
          className={cx(
            'tap flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 font-semibold text-label tablet:px-4',
            t.id === current ? 'bg-text text-bg' : 'bg-raised text-text mouse:hover:bg-pressed',
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cx('numbers font-normal', t.id !== current && 'text-muted')}>{t.count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

/** The device's own picker, with our looks. */
export function Pick({
  label,
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <span className={cx('relative inline-flex shrink-0 items-center', className)}>
      <select
        aria-label={label}
        className="touch:-my-1 field-sizing-content h-9 cursor-pointer appearance-none rounded-full border-transparent bg-raised bg-clip-padding pr-9 pl-4 font-semibold text-label touch:h-11 touch:border-y-4 mouse:hover:bg-pressed [&>option]:bg-surface"
        {...rest}
      >
        {children}
      </select>
      <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-3 z-1 text-muted" />
    </span>
  );
}
