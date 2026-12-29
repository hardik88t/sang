import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';

const TONE = {
  info: [Info, 'text-muted'],
  good: [CircleCheck, 'text-ok'],
  warn: [TriangleAlert, 'text-warn'],
  bad: [CircleAlert, 'text-bad'],
} as const;

/** Something to know on this page. The colour never says it alone: there is an icon and words. */
export function Notice({
  tone = 'info',
  children,
  action,
  className,
}: {
  tone?: keyof typeof TONE;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const [IconOf, colour] = TONE[tone];
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'note'}
      className={cx(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-film bg-surface px-4 py-3 text-label ring-1 ring-line',
        className,
      )}
    >
      <IconOf size={20} aria-hidden className={cx('shrink-0', colour)} />
      <div className="min-w-0 flex-1 basis-48">{children}</div>
      {action}
    </div>
  );
}

/** One word on what something is. */
export function Tag({ tone, children }: { tone?: 'good' | 'warn' | 'bad'; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex h-5.5 shrink-0 items-center gap-1 rounded-chip bg-raised px-1.5 font-semibold text-micro',
        tone ? { good: 'text-ok', warn: 'text-warn', bad: 'text-bad' }[tone] : 'text-muted',
      )}
    >
      {children}
    </span>
  );
}

/** How far along, or how full. `label` is read out; what it means stands beside it in words. */
export function Meter({
  value,
  max = 1,
  label,
  tone,
  big,
  className,
}: {
  value: number;
  max?: number;
  label: string;
  tone?: 'warn';
  big?: boolean;
  className?: string;
}) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cx('overflow-hidden rounded-full bg-pressed', big ? 'h-2' : 'h-1.5', className)}
    >
      <div
        className={cx('h-full rounded-full', tone === 'warn' ? 'bg-warn' : 'bg-accent-text')}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
