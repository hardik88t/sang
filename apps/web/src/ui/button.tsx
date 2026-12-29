import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ComponentType, ReactNode, Ref, SVGProps } from 'react';
import { cx } from './cx.ts';
import { Link, type LinkProps } from './link.tsx';

export type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;
type Look = 'main' | 'plain' | 'quiet' | 'danger' | 'chosen' | 'film' | 'clear' | 'glass' | 'toast' | 'raised';
interface Shape {
  /** main: marigold, one per screen. plain: everything else. quiet: no fill. chosen: a filter that is on.
      Over a film: film (dark behind it), glass, clear (no fill). raised: on a card. toast: on a message. */
  look?: Look;
  small?: boolean;
  /** As high as the box to type in that it stands beside. */
  tall?: boolean;
  /** Shares a row's width with its neighbours: always, or on a phone only. */
  grow?: boolean | 'phone';
  icon?: Icon;
  wide?: boolean;
}

const LOOK: Record<Look, string> = {
  main: 'bg-accent text-on-accent mouse:hover:bg-accent-press active:bg-accent-press',
  plain: 'bg-raised text-text mouse:hover:bg-pressed active:bg-pressed',
  quiet: 'text-text mouse:hover:bg-raised active:bg-raised',
  danger: 'bg-raised text-bad mouse:hover:bg-pressed active:bg-pressed',
  chosen: 'bg-text text-bg',
  film: 'bg-film-shade text-on-film mouse:hover:bg-black active:bg-black',
  clear: 'text-on-film mouse:hover:bg-white/15 active:bg-white/15',
  glass: 'bg-white/20 text-on-film mouse:hover:bg-white/30 active:bg-white/30',
  toast: 'text-bg mouse:hover:bg-bg/15 active:bg-bg/15',
  raised: 'bg-pressed text-text active:opacity-80',
};
const BASE =
  'tap inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full text-label font-semibold ' +
  'transition-[background-color,scale] duration-(--press) active:scale-[0.97] ' +
  'disabled:opacity-45 disabled:active:scale-100 aria-disabled:opacity-45';

const buttonClass = ({ look = 'plain', small, tall, grow, wide }: Shape, extra?: string): string =>
  cx(
    BASE,
    small ? 'h-9 px-3.5' : tall ? 'h-12 px-5 mouse:h-11' : 'h-(--control) px-5',
    grow ? 'flex-1' : 'shrink-0',
    grow === 'phone' && 'side:flex-none',
    wide && 'w-full',
    LOOK[look],
    extra,
  );

export function Button({
  look,
  small,
  tall,
  grow,
  icon: IconOf,
  wide,
  busy,
  className,
  children,
  type = 'button',
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & Shape & { busy?: boolean; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass({ look, small, tall, grow, wide }, className)}
      {...rest}
    >
      {busy ? (
        <LoaderCircle size={18} className="animate-spin" aria-hidden />
      ) : (
        IconOf && <IconOf size={18} aria-hidden />
      )}
      {children}
    </button>
  );
}

export function ButtonLink({
  look,
  small,
  tall,
  grow,
  icon: IconOf,
  wide,
  className,
  children,
  ...rest
}: LinkProps & Shape) {
  return (
    <Link className={buttonClass({ look, small, tall, grow, wide }, className)} {...rest}>
      {IconOf && <IconOf size={18} aria-hidden />}
      {children}
    </Link>
  );
}

/** An icon alone always has a name: `label` is what a screen reader says and a mouse shows. */
export function IconButton({
  label,
  icon: IconOf,
  look = 'quiet',
  dot,
  className,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> & {
  label: string;
  icon: Icon;
  look?: Look;
  dot?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(BASE, 'size-(--control-small) shrink-0', LOOK[look], className)}
      {...rest}
    >
      <IconOf size={20} aria-hidden />
      {dot}
    </button>
  );
}
