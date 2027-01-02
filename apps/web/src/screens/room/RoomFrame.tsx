import { t } from '@sang/words';
import { type CSSProperties, type ReactNode, useEffect, useMemo } from 'react';
import { cx, EDGE, type MenuGroups, useSideSwipe } from '@/ui';
import { type RoomLayout, useAppHeight, useOnlyFilm, useRoomLayout } from './layout.ts';
import { MiniFilm, useCorner } from './MiniFilm.tsx';
import { FilmBar, type FilmHead, FilmLine, RoomBar, type RoomHead, RoomLine } from './RoomBar.tsx';
import { type QueuePlace, SidePanel, type SideParts } from './SidePanel.tsx';
import { type Stage, StageContext, useAwake, useSide } from './stage.ts';

export interface RoomFrameProps {
  /** null: someone watches alone. */
  room: RoomHead | null;
  film: FilmHead | null;
  /** The film moves: only then do the controls go away by themselves. */
  running: boolean;
  /** Somebody is seeking, or a menu of the player is open: the controls stay. */
  busy?: boolean;
  /** The screen is locked: neither the title nor the controls come, whatever is touched. */
  locked?: boolean;
  /** How much of the film is on this device: a button at the film's top right, under the circles. Comes with the controls. */
  onDevice?: ReactNode;
  /** In a corner of another page. Everything on the stage stays the same element, so the film never starts anew. */
  mini: boolean;
  /** The whole window is the app's small one, over other apps. */
  alone?: boolean;
  menu: MenuGroups;
  /** How many wait. */
  queued: number;
  place: QueuePlace;

  /** The player, or `NoFilm`. Fills the box it gets. */
  stage: ReactNode;
  /** Reactions and effects: over the film, under the controls. Can't be touched. */
  floating?: ReactNode;
  /** `Controls`. In sight while `awake`. */
  controls?: ReactNode;
  /** Over the controls, and there while they are gone: the emoji bar, the chat's pop-ups. `--foot` is how much of
      the picture's lower edge the controls take just now, `--cut-l` and `--cut-r` how much of its sides the camera of a
      phone on its side. */
  over?: ReactNode;
  /** One line on the film: "Waiting for leo", "Coming back". */
  notice?: ReactNode;
  /** The call. Lies over the whole window, on every page. */
  circles?: ReactNode;
  /** Beside the room's name: the way into a call that is going on. */
  call?: ReactNode;
  side: SideParts;
  /** What stands beside the names of those parts. */
  sideActions?: SideParts;
  /** What can be done with the film itself. In a room on a laptop beside its title, else first in the `⋮` there is. */
  filmMenu?: MenuGroups;
  /** Under that, when the window is tall enough: what comes next. */
  next?: ReactNode;

  onSmall: () => void;
  onOpen: () => void;
  onLeave: () => void;
  /** How others get in: the room's link, or for someone alone a room to go to with the film. */
  onShare: () => void;
  onToggle: () => void;
}

type Look = RoomLayout | 'mini' | 'alone';
// `--behind`: its colour, for who has to lay that under the whole page (features/phone/under.ts). Without it: black.
const FRAME: Record<Look, string> = {
  upright: 'fixed inset-x-0 top-0 flex h-[var(--app-h,100dvh)] flex-col bg-bg [--behind:var(--bg)]',
  tall: 'fixed inset-0 overflow-hidden bg-black [--cut:max(28px,var(--safe-t))] [--film:min(56.25vw,50dvh)]',
  side: 'fixed inset-0 flex bg-black',
  wide: 'fixed inset-0 flex gap-5 bg-bg px-5 pb-4 pt-1.5 [--behind:var(--bg)]',
  mini: 'contents',
  // Over the pages and the bars, under the circles.
  alone: 'fixed inset-0 z-34 bg-black',
};
const MAIN: Record<Look, string> = {
  // The edge is behind the phone's clock. An edge and no background, which would lie under the film as well.
  upright: 'shrink-0 border-black border-t-(length:--safe-t)',
  tall: 'absolute inset-x-0 top-(--cut) transition-[translate] duration-(--enter) ease-out',
  side: 'relative min-w-0 flex-1',
  // As wide as its height allows: the bar, the film's line and the edges take 136 px.
  wide: 'mx-auto flex min-w-0 max-w-[calc((100dvh-136px)*16/9)] flex-1 flex-col',
  mini: 'contents',
  alone: 'size-full',
};
const FILM: Record<Look, string> = {
  upright: 'h-[min(56.25vw,calc(var(--app-h,100dvh)/2))]',
  tall: 'h-(--film)',
  side: 'size-full',
  wide: 'aspect-video w-full shrink-0 rounded-film',
  mini: 'fixed z-30 aspect-video w-(--mini-w) touch-none rounded-film shadow-float ring-1 ring-white/20',
  alone: 'size-full',
};
const ASIDE: Record<Look, string> = {
  upright: 'flex min-h-0 flex-1 flex-col bg-bg',
  tall: 'absolute inset-x-0 bottom-0 top-[calc(var(--cut)+var(--film))] flex flex-col bg-bg transition-[translate] duration-(--enter) ease-out',
  // A third of the screen, and never too narrow to write in, beside the camera too.
  side: 'w-[max(min(300px,34vw),calc(272px+var(--safe-r)))] shrink-0 flex-col border-line border-l bg-bg pr-(--safe-r)',
  wide: 'w-95 shrink-0 flex-col overflow-hidden rounded-film bg-surface',
  mini: 'hidden',
  alone: 'hidden',
};

/** The window of a room, or of someone watching alone: where the film, the people, the chat and everything one can do lie, however the window is
    held. It knows nothing of rooms or players; each part comes in through its slot. */
export function RoomFrame(p: RoomFrameProps) {
  const layout = useRoomLayout();
  const look = p.alone ? 'alone' : p.mini ? 'mini' : layout;
  // Small, one way or the other: nothing on it but what is going on.
  const small = p.mini || p.alone;
  useAppHeight(look === 'upright');
  useOnlyFilm(look === 'side');
  const stay = !p.running || p.busy === true;
  const { awake: up, wake, rest } = useAwake(stay);
  const awake = up && !p.locked;
  const { side, setSide } = useSide(layout, p.room ? 'chat' : 'queue');
  const { corner, pull } = useCorner();
  const name = p.room?.name ?? p.film?.title ?? t('Watching alone');
  const title = p.room && p.film ? `${p.film.title} · ${name}` : name;
  useEffect(() => {
    if (!p.mini) document.title = t('{title} · Sang', { title });
  }, [title, p.mini]);
  const stage = useMemo<Stage>(
    () => ({
      layout,
      mini: p.mini && !p.alone,
      alone: p.alone ? (p.film ? 'film' : 'faces') : null,
      awake: awake && !p.alone,
      wake,
      rest,
      side,
      setSide,
    }),
    [layout, p.mini, p.alone, p.film, awake, wake, rest, side, setSide],
  );
  const beside = layout === 'side' || layout === 'wide';
  // Someone alone has only the film: one ⋮ is enough for all of it.
  const filmApart = look === 'wide' && p.room !== null;
  const menu = filmApart ? p.menu : [...(p.filmMenu ?? []), ...p.menu];
  const swipe = useSideSwipe(
    () => layout === 'side',
    () => setSide(null),
    side === 'chat' ? EDGE : undefined,
  );
  // Alone on an upright screen the film has black above and below it: the controls lie there, not on the picture.
  const apart = look === 'tall' && !side;
  const foot = !awake || apart || small || !p.controls ? 0 : look === 'upright' ? 52 : 84;
  const dark = look === 'side' || look === 'tall' || look === 'alone' || undefined;
  const seen = cx(
    'pointer-events-none transition-opacity duration-(--enter)',
    awake ? '*:pointer-events-auto' : 'opacity-0',
  );
  return (
    <StageContext value={stage}>
      {/* The same element either way: another kind of element would start the film anew. */}
      <section
        role={p.mini ? 'region' : 'main'}
        aria-label={name}
        data-theme={dark && 'dark'}
        className={cx('text-text', FRAME[look])}
      >
        {!p.mini && <h1 className="sr-only">{name}</h1>}
        <div className={cx(MAIN[look], apart && 'translate-y-[calc((100dvh-var(--film))/2-var(--cut))]')}>
          {look === 'wide' && (
            <RoomBar name={name} room={p.room} menu={menu} call={p.call} onSmall={p.onSmall} onShare={p.onShare} />
          )}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it only sees that a mouse moves; everything one can do has its own button */}
          <div
            data-theme="dark"
            data-on-film
            data-stage
            data-corner={look === 'mini' || undefined}
            className={cx(
              'bg-black',
              look !== 'mini' && 'relative',
              // On an upright phone the film's line lies on the edge, half of it below.
              !apart && look !== 'upright' && 'overflow-hidden',
              FILM[look],
              !awake && !p.mini && 'cursor-none',
            )}
            style={
              look === 'mini'
                ? {
                    [corner.x]: `calc(12px + var(--safe-${corner.x === 'left' ? 'l' : 'r'}))`,
                    [corner.y]:
                      corner.y === 'top'
                        ? 'calc(var(--header-h) + var(--safe-t) + 8px)'
                        : 'calc(var(--bar-h) + var(--safe-b) + 12px)',
                  }
                : ({
                    '--foot': `${foot}px`,
                    '--cut-l': look === 'side' ? 'var(--safe-l)' : '0px',
                    '--cut-r': look === 'side' && !side ? 'var(--safe-r)' : '0px',
                  } as CSSProperties)
            }
            onPointerMove={(e) => !p.mini && e.pointerType === 'mouse' && wake()}
            onPointerLeave={(e) => !p.mini && !stay && e.pointerType === 'mouse' && rest()}
            onFocus={p.mini ? undefined : wake}
            onPointerDown={look === 'mini' ? pull : undefined}
          >
            <div className="absolute inset-0">{p.stage}</div>
            <div className="pointer-events-none absolute inset-0 overflow-hidden">{p.floating}</div>
            {!small && (
              <>
                {look !== 'wide' && (
                  <div
                    className={cx(
                      'absolute inset-x-0 *:w-fit',
                      apart ? 'bottom-full pb-1' : 'top-0 bg-linear-to-b from-black/60 to-transparent pb-8',
                      seen,
                    )}
                  >
                    <FilmBar room={p.room} film={p.film} onSmall={p.onSmall} />
                  </div>
                )}
                {p.onDevice && (
                  <div
                    className={cx(
                      // The circle in the button stands 12 px from the edge.
                      'absolute right-[max(2px,var(--cut-r))]',
                      apart ? 'bottom-full mb-1' : look === 'side' ? 'top-[max(4px,var(--safe-t))]' : 'top-1',
                      seen,
                    )}
                  >
                    {p.onDevice}
                  </div>
                )}
                {p.controls && (
                  <div className={cx('absolute inset-0', seen)}>
                    {!apart && p.film && (
                      <span
                        aria-hidden
                        className="pointer-events-none! absolute inset-x-0 bottom-0 h-28 bg-linear-to-t from-black/75 to-transparent"
                      />
                    )}
                    {p.controls}
                  </div>
                )}
                {p.notice && (
                  <div
                    role="status"
                    className={cx(
                      'words-on-film absolute left-[max(12px,var(--cut-l))] flex items-center gap-2 font-medium text-label transition-[top,bottom] duration-(--enter)',
                      // On an upright phone the circles reach across the top, so it lies above the time instead,
                      // on one line: there is no room for more under the pause button.
                      look === 'upright'
                        ? 'right-3 bottom-[max(4px,var(--foot))]'
                        : cx('max-w-[60%]', look !== 'wide' && awake && !apart ? 'top-14' : 'top-3'),
                    )}
                  >
                    {p.notice}
                  </div>
                )}
                {p.over}
              </>
            )}
            {look === 'mini' && (
              <MiniFilm
                name={p.room?.name ?? null}
                playing={p.film ? p.running : null}
                onToggle={p.onToggle}
                onOpen={p.onOpen}
                onLeave={p.onLeave}
              />
            )}
          </div>
          {look === 'upright' && (
            <RoomLine
              name={name}
              room={p.room}
              film={p.film}
              queued={p.queued}
              menu={menu}
              call={p.call}
              onShare={p.onShare}
            />
          )}
          {look === 'wide' && (
            <div className="flex min-h-0 flex-1 flex-col">
              {p.film && <FilmLine film={p.film} menu={filmApart ? p.filmMenu : undefined} />}
              <div className="min-h-0 flex-1 [container-type:size]">
                <div className="hidden pt-3 [@container_(min-height:104px)]:block">{side !== 'queue' && p.next}</div>
              </div>
            </div>
          )}
        </div>
        <aside
          aria-label={t('Beside the film')}
          className={cx(
            ASIDE[look],
            !small && beside && (side ? 'flex' : 'hidden'),
            look === 'tall' && !side && 'invisible translate-y-full',
          )}
          {...(look === 'side' ? swipe : {})}
        >
          <SidePanel parts={p.side} actions={p.sideActions} place={p.place} here={p.room?.here.length ?? 0} />
        </aside>
      </section>
      {p.circles}
    </StageContext>
  );
}
