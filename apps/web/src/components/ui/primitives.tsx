import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl border border-border bg-card text-card-foreground', className)} {...props} />;
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'flex h-10 w-full rounded-lg border border-[var(--input-line)] bg-[var(--input)] px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-[var(--link)] disabled:cursor-not-allowed disabled:opacity-50',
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
}: React.HTMLAttributes<HTMLSpanElement> & { variant?: 'default' | 'primary' | 'success' | 'danger' | 'warn' }) {
  const styles = {
    default: 'bg-[var(--chip)] text-foreground border-transparent',
    primary: 'bg-[var(--chip-on)] text-[var(--chip-on-text)] border-transparent',
    success: 'bg-[#2ba640]/15 text-[#2ba640] border-[#2ba640]/30',
    danger: 'bg-[#e3261b] text-white border-transparent',
    warn: 'bg-[#ffb020]/15 text-[#ffb020] border-[#ffb020]/30',
  }[variant];
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium', styles, className)}
      {...props}
    />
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
        'relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'bg-[var(--link)]/50' : 'bg-[var(--chip-hover)]',
      )}
    >
      <span
        className={cn(
          'pointer-events-none block h-5 w-5 rounded-full shadow-sm transition-transform',
          checked ? 'translate-x-5 bg-[var(--link)]' : 'translate-x-0 bg-[#cccccc]',
        )}
      />
    </button>
  );
}

/** Clean bottom sheet on phones, centered modal on desktop — exact pre-prototype .sheet parity. */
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
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/55"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full md:w-[min(560px,calc(100vw-24px))] bg-popover text-popover-foreground rounded-t-2xl md:rounded-xl shadow-2xl border border-border/60 flex flex-col overflow-hidden',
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
              className="sang-icon-btn !w-8 !h-8 -mr-2 -mt-1 shrink-0"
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
