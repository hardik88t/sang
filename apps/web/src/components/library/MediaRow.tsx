// One video or folder as a row: picture, name, what it is, and its ⋮ menu.
import type { ReactNode } from 'react';
import { CoverThumb, type CoverIcon } from './CoverThumb';
import { MenuButton } from './MenuSheet';

export function MediaRow({
  name,
  sub,
  thumbs,
  icon,
  badge,
  pct,
  onOpen,
  onMore,
  before,
  after,
}: {
  name: string;
  sub: ReactNode;
  thumbs: string[];
  icon: CoverIcon;
  badge?: string;
  pct?: number;
  onOpen?: () => void;
  onMore?: () => void;
  before?: ReactNode;
  after?: ReactNode;
}) {
  return (
    <div className="group flex items-center gap-1 rounded-xl py-1.5 pl-3 pr-1 hover:bg-[var(--hover)] sm:pl-2">
      {before}
      <button
        type="button"
        disabled={!onOpen}
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer disabled:cursor-default"
      >
        <CoverThumb srcs={thumbs} name={name} icon={icon} badge={badge} pct={pct} small className="w-36 shrink-0 !rounded-lg sm:w-40" />
        <span className="min-w-0 flex-1 self-start pt-0.5">
          <span className="line-clamp-2 text-[15px] font-medium leading-5">{name}</span>
          <span className="mt-0.5 block text-[13px] leading-[18px] text-muted-foreground">{sub}</span>
        </span>
      </button>
      {after}
      {onMore && <MenuButton name={name} onClick={onMore} />}
    </div>
  );
}
