import * as React from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useBackLayer } from '@/lib/backLayer';
import { usePullDown } from '@/lib/usePullDown';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl border border-border bg-card text-card-foreground', className)} {...props} />;
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'flex h-10 w-full rounded-xl border border-[var(--input-line)] bg-[var(--input)] px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:border-[var(--link)] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

/** The phone's own picker with our arrow: like the filter chips, or like a text box with `field`. */
export function Select({ className, children, field, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { field?: boolean }) {
  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      <select
        className={cn(
          'cursor-pointer appearance-none text-sm text-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--link)]',
          field
            ? 'h-10 w-full rounded-xl border border-[var(--input-line)] bg-[var(--input)] pl-3 pr-9'
            : 'h-8 rounded-lg bg-[var(--chip)] pl-3 pr-[30px] font-medium hover:bg-[var(--chip-hover)]',
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-[10px] top-1/2 h-4 w-4 -translate-y-1/2" strokeWidth={2} aria-hidden />
    </span>
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'flex min-h-[38px] w-full rounded-xl border border-[var(--input-line)] bg-[var(--input)] px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:border-[var(--link)] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  className,
  variant = 'default',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { variant?: 'default' | 'primary' | 'success' | 'danger' | 'warn' | 'info' }) {
  const styles = {
    default: 'bg-[var(--chip)] text-foreground border-transparent',
    primary: 'bg-[var(--chip-on)] text-[var(--chip-on-text)] border-transparent',
    success: 'bg-[var(--ok-soft)] text-[var(--ok)] border-[var(--ok)]/25',
    danger: 'bg-[var(--live)] text-white border-transparent',
    warn: 'bg-[var(--warn-soft)] text-[var(--warn)] border-[var(--warn)]/25',
    info: 'bg-[var(--link)]/15 text-[var(--link)] border-[var(--link)]/25',
  }[variant];
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium', styles, className)}
      {...props}
    />
  );
}

export function Banner({
  className,
  tone = 'info',
  children,
  action,
}: {
  className?: string;
  tone?: 'info' | 'warn' | 'danger' | 'success';
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const toneCls = {
    info: 'bg-[var(--chip)] text-foreground border-border',
    warn: 'bg-[var(--warn-soft)] text-[var(--warn)] border-[var(--warn)]/30',
    danger: 'bg-[var(--bad-soft)] text-[var(--bad)] border-[var(--bad)]/30',
    success: 'bg-[var(--ok-soft)] text-[var(--ok)] border-[var(--ok)]/30',
  }[tone];
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium',
        toneCls,
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  className?: string;
}) {
  return (
    <div
      role="group"
      className={cn(
        'inline-grid w-full gap-1 rounded-xl bg-[var(--chip)] p-1',
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'h-8 rounded-lg px-2.5 text-xs font-medium transition-all cursor-pointer',
              active
                ? 'bg-[var(--chip-on)] text-[var(--chip-on-text)] shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  'aria-label': ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  'aria-label'?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors after:absolute after:-inset-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'bg-[var(--link)]/50' : 'bg-[var(--chip-hover)]',
      )}
    >
      <span
        className={cn(
          'pointer-events-none block h-5 w-5 rounded-full shadow-sm transition-transform',
          checked ? 'translate-x-5 bg-[var(--link)]' : 'translate-x-0 bg-[var(--switch-knob)]',
        )}
      />
    </button>
  );
}

/** Clean bottom sheet on phones, centered modal on desktop — consistent top-right × everywhere. */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  tall,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  tall?: boolean;
  children: React.ReactNode;
}) {
  useBackLayer(open, onClose);
  // From the bottom of a phone it can be pulled down to close. On a wide screen it's a window in the middle.
  const panel = React.useRef<HTMLDivElement>(null);
  usePullDown(panel, onClose, open && !window.matchMedia('(min-width: 768px)').matches, true);
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-[var(--overlay-scrim)] backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={panel}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full md:w-[min(560px,calc(100vw-24px))] bg-popover text-popover-foreground rounded-t-2xl md:rounded-2xl shadow-[var(--shadow)] border border-border flex flex-col overflow-hidden',
          tall ? 'h-[85dvh]' : 'max-h-[85dvh]',
        )}
        style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto mt-2.5 mb-2 h-1 w-9 rounded-full bg-[var(--chip-hover)] md:hidden shrink-0" />
        {title && (
          <div className="flex items-start justify-between gap-2 px-5 pt-2 md:pt-4 pb-2 shrink-0">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold leading-tight">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="sang-icon-btn !w-9 !h-9 -mr-2.5 -mt-1.5 -mb-0.5 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
}
