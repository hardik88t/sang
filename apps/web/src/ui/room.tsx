import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { Link } from './link.tsx';
import { Emblem, Faces } from './people.tsx';
import { Still } from './still.tsx';
import { people, span } from './words.ts';

export interface RoomView {
  id: string;
  name: string;
  href: string;
  /** Usernames of who is inside, you left out. */
  here: readonly string[];
  /** This page is in it. */
  inside?: boolean;
  film?: { title: string; poster?: string | null; at?: number; length?: number; playing: boolean } | null;
  /** The last film, when nobody is in. */
  last?: string | null;
  /** "Private", "by mira": what the list shows besides. */
  facts?: readonly string[];
}

const COVER =
  'after:absolute after:inset-0 after:rounded-film focus-visible:outline-none focus-visible:after:outline-[2.5px] focus-visible:after:outline-offset-3';
const PLAIN = `${COVER} focus-visible:after:outline-accent-text`;

/** One line on what is going on: "41 min into Copper Moon". */
export function happening(r: RoomView): string {
  if (!r.here.length && !r.inside) return r.last ? `Last watched ${r.last}` : 'Nobody here yet';
  if (!r.film) return r.here.length ? 'Choosing what to watch' : 'Only you here';
  if (!r.film.playing) return `Paused on ${r.film.title}`;
  return r.film.at && r.film.at >= 60 ? `${span(r.film.at)} into ${r.film.title}` : `Watching ${r.film.title}`;
}

/** The door to a room that has people in it. It looks like the room: the film with its light,
    and the faces where the call's circles are. */
export function RoomDoor({ room, className, big }: { room: RoomView; className?: string; big?: boolean }) {
  const f = room.film;
  return (
    <article className={cx('group relative min-w-0', className)}>
      <Still
        title={f?.title ?? room.name}
        src={f?.poster}
        progress={f?.at && f.length ? f.at / f.length : 0}
        eager
        // The door says the names itself, where nothing lies on top of them.
        bare
        className="shadow-lamp transition-[scale] duration-(--quick) group-active:scale-[0.99]"
      >
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-2/3 bg-linear-to-t from-black/80 to-transparent" />
        <span className="absolute top-3 left-3 flex h-7 items-center gap-1.5 rounded-full bg-film-shade pr-2.5 pl-2 font-semibold text-micro text-on-film">
          <span aria-hidden className="live-dot" /> Live
        </span>
        <Faces names={room.here} size={big ? 52 : 44} max={4} onFilm className="absolute top-3 right-3 opacity-90" />
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-4 pb-4.5 text-on-film">
          <div className="min-w-0 flex-1">
            <h3 className={cx('truncate font-voice', big ? 'text-title laptop:text-display' : 'text-title')}>
              <Link href={room.href} className={cx(COVER, 'focus-visible:after:outline-on-film')}>
                <span className="sr-only">Join </span>
                {room.name}
              </Link>
            </h3>
            <p className="line-clamp-2 text-label text-white/85">
              <b className="font-semibold text-white">{people(room.here)}</b> · {happening(room)}
            </p>
          </div>
          <span
            aria-hidden
            className="grid h-(--control-small) shrink-0 place-items-center rounded-full bg-accent px-5 font-semibold text-label text-on-accent"
          >
            Join
          </span>
        </div>
      </Still>
    </article>
  );
}

/** A room with nobody in it, small: its pattern and its name. */
export function RoomChip({ room, className }: { room: RoomView; className?: string }) {
  return (
    <article
      className={cx(
        'relative flex min-w-0 items-center gap-3 rounded-film bg-surface p-2.5 pr-4 mouse:hover:bg-raised active:bg-raised',
        className,
      )}
    >
      <Emblem name={room.name} size={44} />
      <div className="min-w-0">
        <h3 className="truncate font-semibold text-label">
          <Link href={room.href} className={PLAIN}>
            {room.name}
          </Link>
        </h3>
        <p className="truncate text-muted text-small">{happening(room)}</p>
      </div>
    </article>
  );
}

/** In the list of all rooms. */
export function RoomRow({ room, children }: { room: RoomView; children?: ReactNode }) {
  const live = room.here.length > 0;
  return (
    <li className="-mx-2 relative flex items-center gap-3 rounded-film p-2 mouse:hover:bg-surface">
      <Emblem name={room.name} size={52} />
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-semibold text-body">
          <Link href={room.href} className={PLAIN}>
            {room.name}
          </Link>
        </h3>
        <p className="flex items-center gap-1.5 truncate text-muted text-small">
          {live && <span aria-hidden className="live-dot shrink-0" />}
          <span className="truncate">{live ? `${people(room.here)} · ${happening(room)}` : happening(room)}</span>
        </p>
        {room.facts?.length ? <p className="truncate text-faint text-small">{room.facts.join(' · ')}</p> : null}
      </div>
      {live && <Faces names={room.here} size={32} max={3} className="hidden tablet:flex" />}
      {children && <div className="z-1 flex shrink-0">{children}</div>}
    </li>
  );
}
