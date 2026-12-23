// One video or folder as a row: picture, name, what it is, and its ⋮ menu.
import type { ReactNode } from 'react';
import { CoverThumb, type CoverIcon } from './CoverThumb';
import { MenuButton } from './MenuSheet';

export const ROW_PICTURE = 'w-[104px] shrink-0 !rounded-lg sm:w-[144px]';
export const ROW_TITLE = 'line-clamp-2 break-words text-sm font-medium leading-[19px] sm:text-[15px]';

export function MediaRow({
  name,
  sub,
  thumbs,
  icon,
  badge,
  pct,
  onOpen,
  onMore,
  after,
  handle,
  fixed,
}: {
  name: string;
  sub: ReactNode;
  thumbs: string[];
  icon: CoverIcon;
  badge?: string;
  pct?: number;
  onOpen?: () => void;
  onMore?: () => void;
  after?: ReactNode;
  /** What moves the row, at its right end. */
  handle?: ReactNode;
  /** Rows that can be dragged are all the same height. */
  fixed?: boolean;
}) {
  return (
    <div className={`group flex items-center pl-3 pr-0 hover:bg-[var(--hover)] sm:rounded-xl sm:pl-2 sm:pr-1 ${fixed ? 'h-[74px] sm:h-[94px]' : 'min-h-[74px] py-[7px] sm:min-h-[94px]'}`}>
      <button type="button" disabled={!onOpen} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer disabled:cursor-default">
        <CoverThumb srcs={thumbs} name={name} icon={icon} badge={badge} pct={pct} small className={ROW_PICTURE} />
        <span className="min-w-0 flex-1">
          <span className={ROW_TITLE}>{name}</span>
          <span className={`mt-0.5 text-xs leading-[17px] text-muted-foreground ${fixed ? 'line-clamp-1' : 'block'}`}>{sub}</span>
        </span>
      </button>
      {after}
      {onMore && <MenuButton name={name} onClick={onMore} />}
      {handle}
    </div>
  );
}
