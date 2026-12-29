import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Switch } from '@base-ui/react/switch';
import { Check, ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import { type ReactNode, type SelectHTMLAttributes, useId } from 'react';
import { type Icon, IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { type RowProps, RowText } from './field.tsx';
import { Link } from './link.tsx';
import { Tick } from './pick.tsx';

const ROW = 'flex min-h-14 w-full items-center gap-4 py-2.5 text-left';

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

/** The whole row flips the switch. */
export function SwitchRow({
  checked,
  onChange,
  disabled,
  ...text
}: RowProps & { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the switch is inside
    <label className={cx(ROW, 'cursor-pointer', disabled && 'cursor-not-allowed opacity-55')}>
      <RowText {...text} id={id} />
      <Switch.Root
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-labelledby={id}
        className="flex h-7 w-12 shrink-0 items-center rounded-full border border-edge bg-pressed p-[3px] transition-colors duration-(--quick) data-checked:border-accent-text data-checked:bg-accent"
      >
        <Switch.Thumb className="size-5 rounded-full bg-text transition-[translate,background-color] duration-(--quick) ease-out data-checked:translate-x-5 data-checked:bg-on-accent" />
      </Switch.Root>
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
          label={`Fewer: ${text.label}`}
          icon={Minus}
          disabled={disabled || value <= min}
          onClick={() => onChange(value - 1)}
        />
        <output className="numbers w-8 text-center font-semibold text-body">{value}</output>
        <IconButton
          look="plain"
          label={`More: ${text.label}`}
          icon={Plus}
          disabled={disabled || value >= max}
          onClick={() => onChange(value + 1)}
        />
      </div>
    </div>
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
  note?: ReactNode;
  icon?: Icon;
}

/** One of a few, each with a line that says what it means. */
export function ChoiceList<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<Option<T>>;
  onChange: (v: T) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      className="divide-y divide-line"
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: the radio is inside
        <label key={o.value} className={cx(ROW, 'cursor-pointer')}>
          <RowText icon={o.icon} label={o.label} note={o.note} />
          <Radio.Root
            value={o.value}
            className="grid size-6 shrink-0 place-items-center rounded-full border border-edge data-checked:border-accent-text data-checked:bg-accent"
          >
            <Radio.Indicator>
              <Check size={16} strokeWidth={3} className="text-on-accent" aria-hidden />
            </Radio.Indicator>
          </Radio.Root>
        </label>
      ))}
    </RadioGroup>
  );
}

/** Two to four short words side by side. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      className={cx('grid auto-cols-fr grid-flow-col gap-1 rounded-full bg-raised p-1', className)}
    >
      {options.map((o) => (
        <Radio.Root
          key={o.value}
          value={o.value}
          className="tap grid h-9 cursor-pointer place-items-center rounded-full px-3 font-semibold text-label text-muted transition-colors duration-(--quick) data-checked:bg-text data-checked:text-bg"
        >
          {o.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}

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
  return (
    <nav aria-label={label} className="no-bar -mx-(--edge-x) flex gap-2 overflow-x-auto px-(--edge-x) py-1">
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? 'page' : undefined}
          className={cx(
            'tap flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 font-semibold text-label',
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
        className="touch:-my-1 h-9 cursor-pointer appearance-none rounded-full border-transparent bg-raised bg-clip-padding pr-9 pl-4 font-semibold text-label touch:h-11 touch:border-y-4 mouse:hover:bg-pressed [&>option]:bg-surface"
        {...rest}
      >
        {children}
      </select>
      <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-3 z-1 text-muted" />
    </span>
  );
}
