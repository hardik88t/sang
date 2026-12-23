// The ⋮ menu of a video or a playlist: a sheet of actions.
import { EllipsisVertical, type LucideIcon } from 'lucide-react';
import { Sheet } from '@/components/ui/primitives';

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  sub?: string;
  danger?: boolean;
  onClick: () => void;
}

export interface MenuView {
  title: string;
  subtitle?: string;
  actions: MenuAction[];
}

export function MenuButton({ name, onClick, className = '' }: { name: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}
      aria-label={`More for ${name}`}
      aria-haspopup="dialog"
      title="More"
      className={`sang-icon-btn shrink-0 text-muted-foreground ${className}`}
    >
      <EllipsisVertical className="h-5 w-5" />
    </button>
  );
}

export function MenuSheet({ menu, onClose }: { menu: MenuView | null; onClose: () => void }) {
  return (
    <Sheet open={Boolean(menu)} onClose={onClose} title={menu?.title} subtitle={menu?.subtitle}>
      <div className="pb-2">
        {menu?.actions.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={() => {
              onClose();
              a.onClick();
            }}
            className={`flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer ${a.danger ? 'text-[var(--bad)]' : ''}`}
          >
            <a.icon className="h-5 w-5 shrink-0" />
            <span className="min-w-0">
              <span className="block text-[15px] font-medium">{a.label}</span>
              {a.sub && <small className="block text-xs text-muted-foreground">{a.sub}</small>}
            </span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
