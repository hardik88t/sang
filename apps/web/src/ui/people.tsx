import { useAvatar } from './avatars.ts';
import { cx } from './cx.ts';
import { hue } from './words.ts';

interface MarkProps {
  name: string;
  /** Pixels. */
  size?: number;
  className?: string;
}

function Mark({ kind, name, size = 36, className }: MarkProps & { kind: 'face' | 'room' }) {
  const src = useAvatar(kind, name);
  return (
    <span
      aria-hidden
      className={cx(
        'grid shrink-0 place-items-center overflow-hidden font-semibold text-white',
        kind === 'face' ? 'rounded-full' : 'rounded-emblem',
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        // Behind the letter only: behind the picture it would show as a hairline around the corners.
        ...(!src && { background: `hsl(${hue(name)} 38% 38%)` }),
      }}
    >
      {src ? (
        <img src={src} alt="" width={size} height={size} className="size-full" />
      ) : (
        name.trim().charAt(0).toUpperCase()
      )}
    </span>
  );
}

/** A person: always a circle. The name is said beside it, so the picture itself is silent. */
export const Face = (p: MarkProps) => <Mark kind="face" {...p} />;
/** A room: always a soft square with its own pattern. */
export const Emblem = (p: MarkProps) => <Mark kind="room" {...p} />;

/** Who is there, as in a call: circles side by side, with a number for the rest. */
export function Faces({
  names,
  size = 36,
  max = 4,
  onFilm,
  className,
}: {
  names: readonly string[];
  size?: number;
  max?: number;
  onFilm?: boolean;
  className?: string;
}) {
  const shown = names.length > max ? names.slice(0, max - 1) : names;
  const rest = names.length - shown.length;
  const ring = onFilm ? 'ring-2 ring-white/70' : 'ring-2 ring-bg';
  return (
    <span aria-hidden className={cx('flex', className)}>
      {shown.map((n, i) => (
        <Face key={n} name={n} size={size} className={cx(ring, i > 0 && '-ml-2')} />
      ))}
      {rest > 0 && (
        <span
          className={cx('-ml-2 numbers grid place-items-center rounded-full bg-raised font-semibold text-micro', ring)}
          style={{ width: size, height: size }}
        >
          +{rest}
        </span>
      )}
    </span>
  );
}
