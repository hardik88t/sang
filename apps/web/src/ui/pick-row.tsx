import { t } from '@sang/words';
import { GripVertical } from 'lucide-react';
import { memo } from 'react';
import { cx } from './cx.ts';
import { FilmRow, type FilmView } from './film.tsx';
import type { RowHandle } from './gestures/row-drag.ts';
import type { MenuGroups } from './menu.tsx';
import { type Picking, Tick } from './pick.tsx';

export interface PickRowProps {
  film: FilmView;
  menuOf: (film: FilmView) => MenuGroups;
  /** Tapping picks, and doesn't open. */
  picking: boolean;
  picked: boolean;
  onPick: Picking['pick'];
  /** The list is being put in order, and this one is number `i` of `of`. */
  handle?: RowHandle | undefined;
  i?: number | undefined;
  of?: number | undefined;
  /** It's in someone's hand. */
  held?: boolean;
  /** Pixels from its own place, while one is moved. */
  shift?: number;
}

/**
 * A film in a list that can be hundreds long. Only the rows that changed are drawn again, so what they're given stays the
 * same object as long as it says the same: `useFilmViews`, `useSteady`.
 */
export const PickRow = memo(function PickRow(row: PickRowProps) {
  const { film, menuOf, picking, picked, onPick, handle, i = 0, of, held, shift } = row;
  return (
    <FilmRow
      film={film}
      menu={handle ? undefined : () => menuOf(film)}
      picked={picked}
      lead={picking ? <Tick on={picked} /> : undefined}
      onPick={picking ? (e) => onPick(film.id, e.shiftKey) : undefined}
      // The first one held begins it. After that, holding one picks all between it and the last.
      onHold={handle ? undefined : () => onPick(film.id, picking)}
      data-row
      style={held ? { translate: `0 ${shift}px`, zIndex: 2 } : shift ? { translate: `0 ${shift}px` } : undefined}
      className={cx(
        // While many are touched one after another, those off the screen cost nothing. Not all the time: a list that's
        // come back to would have to guess how high they are, and open in another place.
        '[contain-intrinsic-size:auto_4rem]',
        (picking || handle) && '[content-visibility:auto]',
        held ? 'bg-raised shadow-float' : 'in-data-moving:transition-[translate] in-data-moving:duration-(--quick)',
      )}
      tail={
        handle && (
          <button
            type="button"
            aria-label={t('Move {title}, number {i} of {of}', { title: film.title, i: i + 1, of: of ?? 0 })}
            className="z-1 grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted"
            onPointerDown={(e) => handle.down(e, i)}
            onPointerMove={handle.move}
            onPointerUp={handle.up}
            onPointerCancel={handle.cancel}
            onKeyDown={(e) => handle.key(e, i)}
          >
            <GripVertical size={20} aria-hidden />
          </button>
        )
      }
    />
  );
});
