import { t } from '@sang/words';
import { ChevronDown, ListVideo, Share2, UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, cx, Emblem, IconButton, type MenuGroups, MoreMenu, people } from '@/ui';
import { useStage } from './stage.ts';

export interface RoomHead {
  id: string;
  name: string;
  /** Everyone inside, once each, you among them. */
  here: readonly string[];
  me: string;
  /** This device's line to the room. */
  line: 'good' | 'coming' | 'lost';
}
export interface FilmHead {
  title: string;
  /** "1 h 52 min · added by mira" */
  facts?: string;
}

const DOT = { good: 'bg-ok', coming: 'bg-warn', lost: 'bg-live' } as const;

/** "4 here · you, mira, leo and noor" */
export function whoIsHere({ here, me }: Pick<RoomHead, 'here' | 'me'>): string {
  const others = here.filter((name) => name !== me);
  return others.length
    ? t('{n} here · {names}', { n: others.length + 1, names: people([t('you'), ...others], 4) })
    : t('Only you here');
}

/** A number on a button: how many wait in the queue, how many are in the call. */
export function Badge({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="numbers absolute top-0 right-0 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-text px-1 font-bold text-bg text-micro"
    >
      {children}
    </span>
  );
}

function RoomFace({ room, size }: { room: RoomHead; size: number }) {
  return (
    <span className="relative shrink-0">
      <Emblem name={room.name} size={size} />
      <span
        aria-hidden
        className={cx('-right-0.5 -bottom-0.5 absolute size-3 rounded-full ring-2 ring-bg', DOT[room.line])}
      />
    </span>
  );
}

/** Over the film on a laptop: where you are, who is here, how others get in. */
export function RoomBar({
  name,
  room,
  menu,
  call,
  onSmall,
  onShare,
}: {
  /** The room's, or the film's for someone watching alone. */
  name: string;
  room: RoomHead | null;
  menu: MenuGroups;
  /** The way into a call that is going on. */
  call?: ReactNode;
  onSmall: () => void;
  onShare: () => void;
}) {
  const { side, setSide } = useStage();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2">
      <IconButton label={t('Keep watching in a corner')} icon={ChevronDown} onClick={onSmall} className="-ml-2" />
      {room && (
        <button
          type="button"
          aria-pressed={side === 'people'}
          onClick={() => setSide(side === 'people' ? null : 'people')}
          className="tap flex h-12 min-w-0 items-center gap-3 rounded-field pr-3 text-left mouse:hover:bg-raised"
        >
          <RoomFace room={room} size={40} />
          <span className="min-w-0">
            <span className="block truncate font-voice text-heading leading-5">{room.name}</span>
            <span className="block truncate text-muted text-small">{whoIsHere(room)}</span>
          </span>
        </button>
      )}
      <span className="flex-1" />
      {call}
      <Button small icon={room ? Share2 : UsersRound} onClick={onShare}>
        {room ? t('Share link') : t('Watch together')}
      </Button>
      <MoreMenu name={name} groups={menu} className="-mr-2" />
    </header>
  );
}

/** What it says under the film's name: the room and who is in it, or what is known of the film. */
const under = (room: RoomHead | null, film: FilmHead | null) => {
  if (!room) return film?.facts ?? t('Only you');
  if (!film) return whoIsHere(room);
  return `${room.name} · ${room.here.length > 1 ? t('{n} here', { n: room.here.length }) : t('only you')}`;
};

/** Under the film on an upright phone: one line for the film and the room, so the chat keeps the height. */
export function RoomLine({
  name,
  room,
  film,
  queued,
  menu,
  call,
  onShare,
}: {
  /** The room's, or the film's for someone watching alone. */
  name: string;
  room: RoomHead | null;
  film: FilmHead | null;
  queued: number;
  menu: MenuGroups;
  /** The way into a call that is going on. */
  call?: ReactNode;
  onShare: () => void;
}) {
  const { side, setSide } = useStage();
  if (!room)
    return (
      <header className="flex h-15 shrink-0 items-center border-line border-b bg-bg pr-1 pl-4">
        <div className="min-w-0 flex-1">
          <p className="truncate font-voice text-heading leading-5">{film?.title}</p>
          <p className="truncate text-muted text-small">{under(room, film)}</p>
        </div>
        <IconButton label={t('Watch together')} icon={UsersRound} onClick={onShare} />
        <MoreMenu name={name} groups={menu} />
      </header>
    );
  const swap = (to: 'people' | 'queue') => () => setSide(side === to ? null : to);
  return (
    <header className="flex h-15 shrink-0 items-center border-line border-b bg-bg pr-1 pl-3">
      <button
        type="button"
        aria-pressed={side === 'people'}
        onClick={swap('people')}
        className="flex h-full min-w-0 flex-1 items-center gap-3 text-left"
      >
        <RoomFace room={room} size={38} />
        <span className="min-w-0">
          <span className="block truncate font-voice text-heading leading-5">{film?.title ?? room.name}</span>
          <span className="block truncate text-muted text-small">{under(room, film)}</span>
        </span>
      </button>
      {call}
      <IconButton
        label={queued ? t('Queue, {n} waiting', { n: queued }) : t('Queue')}
        icon={ListVideo}
        aria-pressed={side === 'queue'}
        onClick={swap('queue')}
        className={cx(side === 'queue' && 'bg-raised')}
        dot={queued > 0 && <Badge>{queued}</Badge>}
      />
      <MoreMenu name={name} groups={menu} />
    </header>
  );
}

/** Over the film, at its top left. The right belongs to the circles, so nothing else ever lies there. */
export function FilmBar({
  room,
  film,
  onDevice,
  onSmall,
}: {
  room: RoomHead | null;
  film: FilmHead | null;
  onDevice?: ReactNode;
  onSmall: () => void;
}) {
  const { layout, side, setSide } = useStage();
  const opens = room ? 'people' : 'queue';
  return (
    <div
      className={cx(
        'flex items-center gap-1 pl-[max(4px,var(--cut-l))]',
        // Held upright, the film begins below the clock already.
        layout === 'side' ? 'pt-[max(4px,var(--safe-t))]' : 'pt-1',
      )}
    >
      <IconButton label={t('Keep watching in a corner')} icon={ChevronDown} onClick={onSmall} look="clear" />
      {layout !== 'upright' && (
        <button
          type="button"
          onClick={() => setSide(side === opens ? null : opens)}
          className="words-on-film max-w-[42vw] rounded-field px-1.5 py-1 text-left"
        >
          <span className="block truncate font-voice text-heading leading-5">{film?.title ?? room?.name}</span>
          <span className="block truncate text-small">{under(room, film)}</span>
        </button>
      )}
      {onDevice}
    </div>
  );
}

/** Under the film on a laptop: what is on, and what can be done with it. */
export function FilmLine({ film, menu = [] }: { film: FilmHead; menu?: MenuGroups | undefined }) {
  return (
    <div className="flex min-h-14 shrink-0 items-center gap-3 pt-3">
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-voice text-title leading-7">{film.title}</h2>
        {film.facts && <p className="truncate text-muted text-small">{film.facts}</p>}
      </div>
      <MoreMenu name={film.title} groups={menu} className="-mr-2" />
    </div>
  );
}
