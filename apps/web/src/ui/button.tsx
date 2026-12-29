import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ComponentType, ReactNode, Ref, SVGProps } from 'react';
import { cx } from './cx.ts';
import { Link, type LinkProps } from './link.tsx';

export type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;
type Look = 'main' | 'plain' | 'quiet' | 'danger' | 'film';
interface Shape {
  /** main: marigold, one per screen. plain: everything else. quiet: no fill. film: over a picture. */
  look?: Look;
  small?: boolean;
  icon?: Icon;
  wide?: boolean;
}

const LOOK: Record<Look, string> = {
  main: 'bg-accent text-on-accent mouse:hover:bg-accent-press active:bg-accent-press',
  plain: 'bg-raised text-text mouse:hover:bg-pressed active:bg-pressed',
  quiet: 'text-text mouse:hover:bg-raised active:bg-raised',
  danger: 'bg-raised text-bad mouse:hover:bg-pressed active:bg-pressed',
  film: 'bg-film-shade text-on-film mouse:hover:bg-black active:bg-black',
};

export const buttonClass = ({ look = 'plain', small, wide }: Shape, extra?: string): string =>
  cx(
    'tap inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-full text-label font-semibold',
    'transition-[background-color,scale] duration-(--press) active:scale-[0.97]',
    'disabled:opacity-45 disabled:active:scale-100 aria-disabled:opacity-45',
    small ? 'h-9 px-3.5' : 'h-(--control) px-5',
    wide && 'w-full',
    LOOK[look],
    extra,
  );

export function Button({
  look,
  small,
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
      className={buttonClass({ look, small, wide }, className)}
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

export function ButtonLink({ look, small, icon: IconOf, wide, className, children, ...rest }: LinkProps & Shape) {
  return (
    <Link className={buttonClass({ look, small, wide }, className)} {...rest}>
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
      className={buttonClass({ look }, cx('size-(--control-small) px-0', className))}
      {...rest}
    >
      <IconOf size={20} aria-hidden />
      {dot}
    </button>
  );
}
