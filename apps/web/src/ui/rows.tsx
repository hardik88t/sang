import { t } from '@sang/words';
import { ChevronRight, Minus, Plus } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { type RowProps, RowText } from './field.tsx';
import { Link } from './link.tsx';
import { Tick } from './pick.tsx';

/** Lower in a sheet, so that the film's settings are in sight at once, and the film above them too. */
export const ROW =
  'flex min-h-14 w-full items-center gap-4 py-2.5 text-left in-data-sheet:min-h-13 mouse:in-data-sheet:min-h-12';

/** Rows that belong together: settings, a room's rules. */
export function Rows({
  title,
  note,
  action,
  children,
}: {
  title?: string;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className="mb-8 in-data-sheet:mb-2">
      {(title || action) && (
        <div className="mb-1 flex min-h-9 items-center gap-3">
          {title && (
            <h2 id={id} className="flex-1 font-voice text-heading">
              {title}
            </h2>
          )}
          {action}
        </div>
      )}
      {note && <p className="mb-2 text-label text-muted">{note}</p>}
      <div className="divide-y divide-line rounded-film bg-surface px-4 in-data-sheet:px-0">{children}</div>
    </section>
  );
}

/** One of many that can be on together. `some`: only part of what it stands for is. */
export function CheckRow({
  on,
  some,
  onChange,
  disabled,
  ...text
}: RowProps & { on: boolean; some?: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <label
      className={cx(
        ROW,
        'cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-accent-text',
        disabled && 'cursor-not-allowed opacity-55',
      )}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={on}
        disabled={disabled}
        ref={(el) => {
          if (el) el.indeterminate = Boolean(some) && !on;
        }}
        onChange={(e) => onChange(e.target.checked)}
      />
      <Tick on={on} />
      <RowText {...text} />
    </label>
  );
}

/** Goes to a page, or opens a sheet. */
export function LinkRow({
  href,
  onClick,
  value,
  danger,
  ...text
}: RowProps & { href?: string; onClick?: () => void; value?: ReactNode; danger?: boolean }) {
  const inside = (
    <>
      <RowText {...text} />
      {value && <span className="max-w-[45%] shrink-0 truncate text-label text-muted">{value}</span>}
      <ChevronRight size={18} aria-hidden className="shrink-0 text-faint" />
    </>
  );
  const look = cx(ROW, danger && 'text-bad [&_svg]:text-bad');
  return href ? (
    <Link href={href} className={look}>
      {inside}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={look}>
      {inside}
    </button>
  );
}

export function StepperRow({
  value,
  min,
  max,
  onChange,
  disabled,
  ...text
}: RowProps & { value: number; min: number; max: number; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <div className={cx(ROW, disabled && 'opacity-55')}>
      <RowText {...text} />
      <div className="flex shrink-0 items-center gap-1">
        <IconButton
          look="plain"
          label={t('Fewer: {label}', { label: text.label })}
          icon={Minus}
          disabled={disabled || value <= min}
          onClick={() => onChange(value - 1)}
        />
        <output className="numbers w-8 text-center font-semibold text-body">{value}</output>
        <IconButton
          look="plain"
          label={t('More: {label}', { label: text.label })}
          icon={Plus}
          disabled={disabled || value >= max}
          onClick={() => onChange(value + 1)}
        />
      </div>
    </div>
  );
}
