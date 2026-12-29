import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { Link } from './link.tsx';
import { Still } from './still.tsx';
import { count } from './words.ts';

export interface PlaylistView {
  id: string;
  name: string;
  href: string;
  videos: number;
  /** Its first pictures: one big, two beside it. */
  posters: ReadonlyArray<string | null>;
  sub?: ReactNode;
}

/** A playlist is several films, and looks like it: one large, two small beside it. */
export function PlaylistCover({
  name,
  posters,
  className,
}: Pick<PlaylistView, 'name' | 'posters'> & { className?: string }) {
  // One without a picture has nothing to show at this size. Without any, the playlist's name does.
  const pictures = posters.filter((poster) => poster !== null);
  const [a, b, c] = pictures;
  if (pictures.length < 2) return <Still title={name} src={a} className={className} />;
  return (
    <div className={cx('grid aspect-video grid-cols-[2fr_1fr] gap-0.5 overflow-hidden rounded-film', className)}>
      <Still title={name} src={a} bare size="fill" />
      <div className={cx('grid gap-0.5', c && 'grid-rows-2')}>
        <Still title={`${name} 2`} src={b} bare size="fill" />
        {c && <Still title={`${name} 3`} src={c} bare size="fill" />}
      </div>
    </div>
  );
}

export function PlaylistCard({ list, className }: { list: PlaylistView; className?: string }) {
  return (
    <article className={cx('group relative min-w-0', className)}>
      <PlaylistCover
        name={list.name}
        posters={list.posters}
        className="transition-[scale] duration-(--quick) group-active:scale-[0.985]"
      />
      <h3 className="mt-2 truncate font-semibold text-label">
        <Link
          href={list.href}
          className="after:absolute after:inset-0 after:rounded-film focus-visible:outline-none focus-visible:after:outline-[2.5px] focus-visible:after:outline-accent-text focus-visible:after:outline-offset-2"
        >
          {list.name}
        </Link>
      </h3>
      <p className="truncate text-muted text-small">
        {count(list.videos, 'video')}
        {list.sub && <> · {list.sub}</>}
      </p>
    </article>
  );
}
