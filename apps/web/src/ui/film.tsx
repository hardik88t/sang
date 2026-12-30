import { type HTMLAttributes, type MouseEvent, type ReactNode, useId } from 'react';
import { cx } from './cx.ts';
import { useHold } from './gestures/hold.ts';
import { Link } from './link.tsx';
import { type Menu, type MenuGroups, MoreMenu } from './menu.tsx';
import { Still, type StillProps } from './still.tsx';
import { left } from './words.ts';

export interface FilmView {
  id: string;
  title: string;
  /** Where tapping goes: it plays, from where they left it. */
  href: string;
  poster?: string | null;
  length?: number | null;
  /** Seconds in. */
  at?: number;
  watched?: boolean;
  /** All of it is on this device. */
  here?: boolean;
  /** One line: where it's from, which playlist, or what's wrong with it. */
  sub?: ReactNode;
  /** Something needs their attention: the line under the title says so in the warning colour. */
  trouble?: string;
}

const still = (f: FilmView): Omit<StillProps, 'className'> => ({
  title: f.title,
  src: f.poster,
  length: f.length,
  progress: f.length && f.at ? f.at / f.length : 0,
  watched: f.watched,
  here: f.here,
});
/** What's wrong comes first, then how much is left, then where it's from. A row has room for both. */
function line(f: FilmView, both: boolean): ReactNode {
  if (f.trouble) return <span className="text-warn">{f.trouble}</span>;
  const rest = f.length && f.at && !f.watched ? left(f.at, f.length) : null;
  if (!rest) return f.sub;
  return both && f.sub ? (
    <>
      {rest} · {f.sub}
    </>
  ) : (
    rest
  );
}

/** On a shelf or in a grid. The whole card is one link; ⋮ is the only other stop for the Tab key. */
export function FilmCard({
  film,
  menu,
  eager,
  className,
}: {
  film: FilmView;
  menu?: MenuGroups;
  eager?: boolean;
  className?: string;
}) {
  return (
    <article className={cx('group relative min-w-0', className)}>
      <Still
        {...still(film)}
        eager={eager}
        className="transition-[scale] duration-(--quick) group-active:scale-[0.985]"
      />
      <div className="mt-2 flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 font-semibold text-label">
            <Link
              href={film.href}
              className="after:absolute after:inset-0 after:rounded-film focus-visible:outline-none focus-visible:after:outline-[2.5px] focus-visible:after:outline-accent-text focus-visible:after:outline-offset-2"
            >
              {film.title}
            </Link>
          </h3>
          <p className="truncate text-muted text-small">{line(film, false)}</p>
        </div>
        {menu && <MoreMenu name={film.title} groups={menu} className="-mt-2 -mr-2 z-1" />}
      </div>
    </article>
  );
}

/** In a list. Tapping plays it, holding it picks it. `lead` is a tick while picking, `tail` a handle while reordering. */
export function FilmRow({
  film,
  menu,
  lead,
  below,
  tail,
  picked,
  onPick,
  onHold,
  className,
  ...rest
}: {
  film: FilmView;
  menu?: Menu | undefined;
  lead?: ReactNode;
  /** Under its name, instead of what there is to say of it: how far a download is. */
  below?: ReactNode;
  tail?: ReactNode;
  picked?: boolean;
  onPick?: ((e: MouseEvent) => void) | undefined;
  onHold?: (() => void) | undefined;
} & Omit<HTMLAttributes<HTMLLIElement>, 'onClick'>) {
  const id = useId();
  const { onClick, ...pointer } = useHold(onHold, onPick);
  const cover =
    'text-left after:absolute after:inset-0 after:rounded-film focus-visible:outline-none focus-visible:after:outline-[2.5px] focus-visible:after:outline-accent-text focus-visible:after:-outline-offset-2';
  return (
    <li
      className={cx(
        '-mx-2 relative flex gap-3 rounded-film p-2 mouse:hover:bg-surface',
        // What stands below can be long: why a download stopped, and what to do.
        below ? 'items-start' : 'items-center',
        picked && 'bg-raised',
        className,
      )}
      {...rest}
      {...pointer}
    >
      {lead}
      <Still {...still(film)} bare size="row" />
      <div className="min-w-0 flex-1">
        <h3 id={id} className="line-clamp-2 font-semibold text-label tablet:text-body">
          {onPick ? (
            <button type="button" aria-pressed={picked} onClick={onClick} className={cover}>
              {film.title}
            </button>
          ) : (
            <Link href={film.href} onClick={onClick} draggable={false} className={cover}>
              {film.title}
            </Link>
          )}
        </h3>
        {below ? (
          // Its buttons work. A press on anything else opens the film.
          <div className="pointer-events-none relative z-1 mt-1 [&_button]:pointer-events-auto">{below}</div>
        ) : (
          // Where there's little room it takes a second line: what's last can be who sees it, or when a download goes.
          <p className="line-clamp-2 text-muted text-small">{line(film, true)}</p>
        )}
      </div>
      {!onPick && menu && <MoreMenu name={film.title} groups={menu} className={cx('z-1', !tail && '-mr-2')} />}
      {tail}
    </li>
  );
}
