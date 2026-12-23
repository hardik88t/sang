// How a page of settings is set out (Settings, Admin): a big title, sections
// under plain headings, and rows with an icon, a name, a line on what it does
// and the control at the right end. The same rows as the sheets over the video.
import type { ReactNode } from 'react';
import { Minus, Plus, type LucideIcon } from 'lucide-react';
import { PAGE, PageHead } from './PageHead';

export function SettingsPageFrame({ title, sub, action, children }: { title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <div className={`${PAGE} max-w-[768px]`}>
      <PageHead title={title} sub={sub}>{action}</PageHead>
      {children}
    </div>
  );
}

export function SettingsSection({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mx-3 flex min-h-[36px] items-center gap-3 sm:mx-0">
        <h2 className="min-w-0 flex-1 text-[20px] font-bold leading-7">{title}</h2>
        {action}
      </div>
      {note && <p className="mx-3 pb-1 text-[13px] leading-[18px] text-muted-foreground sm:mx-0">{note}</p>}
      <div className="pt-1">{children}</div>
    </section>
  );
}

/** One setting. Its control goes in `children`; `picture` takes the icon's place. */
export function SettingsRow({ icon: Icon, picture, name, sub, onClick, pressed, danger, children }: {
  icon?: LucideIcon;
  picture?: ReactNode;
  name: ReactNode;
  sub?: ReactNode;
  onClick?: () => void;
  pressed?: boolean;
  danger?: boolean;
  children?: ReactNode;
}) {
  const inside = (
    <>
      {picture || (Icon && <span className="grid w-[24px] shrink-0 place-items-center"><Icon className="h-5 w-5" /></span>)}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium leading-5">{name}</span>
        {sub && <span className="mt-0.5 block text-[13px] leading-[18px] text-muted-foreground">{sub}</span>}
      </span>
      {children}
    </>
  );
  const cls = `flex ${sub ? 'min-h-[56px]' : 'min-h-[48px]'} w-full items-center gap-4 px-3 py-2 text-left sm:rounded-xl sm:px-2`;
  if (onClick) return <button type="button" onClick={onClick} aria-pressed={pressed} className={`${cls} cursor-pointer hover:bg-[var(--hover)] ${danger ? 'text-[var(--bad)]' : ''}`}>{inside}</button>;
  return <div className={cls}>{inside}</div>;
}

export function NumberControl({ name, value, min, max, onChange }: { name: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const btn = 'sang-chip-btn icon-only';
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <button type="button" className={btn} aria-label={`Fewer: ${name}`} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus className="h-4 w-4" /></button>
      <span className="w-7 text-center text-[15px] font-semibold tabular-nums">{value}</span>
      <button type="button" className={btn} aria-label={`More: ${name}`} disabled={value >= max} onClick={() => onChange(value + 1)}><Plus className="h-4 w-4" /></button>
    </span>
  );
}
