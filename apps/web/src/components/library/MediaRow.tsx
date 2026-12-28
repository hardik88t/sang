// One video or folder as a row: picture, name, what it is, details chevron, and its ⋮ menu.
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Check, ChevronRight } from 'lucide-react';
import { useHold } from '@/lib/useHold';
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
  detailsId,
  after,
  handle,
  fixed,
  picking,
  picked,
  onPick,
}: {
  name: string;
  sub: ReactNode;
  thumbs: string[];
  icon: CoverIcon;
  badge?: string;
  pct?: number;
  onOpen?: () => void;
  onMore?: () => void;
  /** Route id for /video/$id; renders a chevron button when not in multi-select mode. */
  detailsId?: string | null;
  after?: ReactNode;
  /** What moves the row, at its right end. */
  handle?: ReactNode;
  /** Rows that can be dragged are all the same height. */
  fixed?: boolean;
  /** Videos are being picked: a tap picks this one, or lets it go. */
  picking?: boolean;
  picked?: boolean;
  /** Holding the row picks it too. */
  onPick?: () => void;
}) {
  const press = useHold(picking ? undefined : onPick, (e) => (onPick && (picking || e.ctrlKey || e.metaKey) ? onPick() : onOpen?.()));
  return (
    <div className={`group flex items-center pl-3 pr-0 sm:rounded-xl sm:pl-2 sm:pr-1 ${picked ? 'bg-[var(--chip)]' : 'hover:bg-[var(--hover)]'} ${fixed ? 'h-[74px] sm:h-[94px]' : 'min-h-[74px] py-[7px] sm:min-h-[94px]'}`}>
      <button type="button" disabled={!onOpen && !onPick} {...press} {...(picking ? { role: 'checkbox', 'aria-checked': Boolean(picked) } : {})} className="flex min-w-0 select-none flex-1 items-center gap-3 text-left cursor-pointer disabled:cursor-default">
        <CoverThumb srcs={thumbs} name={name} icon={icon} badge={badge} pct={pct} small className={ROW_PICTURE} />
        <span className="min-w-0 flex-1">
          <span className={ROW_TITLE}>{name}</span>
          <span className={`mt-0.5 text-xs leading-[17px] text-muted-foreground ${fixed ? 'line-clamp-1' : 'block'}`}>{sub}</span>
        </span>
      </button>
      {picking ? (
        <span aria-hidden className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center" onClick={onPick}>
          <span className={`grid h-6 w-6 place-items-center rounded-full border-2 ${picked ? 'border-[var(--chip-on)] bg-[var(--chip-on)] text-[var(--chip-on-text)]' : 'border-muted-foreground'}`}>
            {picked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
          </span>
        </span>
      ) : (
        <>
          {after}
          {detailsId && (
            <Link
              to="/video/$id"
              params={{ id: detailsId }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}
              aria-label={`Details for ${name}`}
              title="Video details"
              className="sang-icon-btn shrink-0 text-muted-foreground"
            >
              <ChevronRight className="h-5 w-5" />
            </Link>
          )}
          {onMore && <MenuButton name={name} onClick={onMore} />}
          {handle}
        </>
      )}
    </div>
  );
}
