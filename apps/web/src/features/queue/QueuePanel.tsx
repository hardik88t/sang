import type { QueueItem, QueueState } from '@sang/protocol';
import { t } from '@sang/words';
import { ArrowUpToLine, GripVertical, ListPlus, ListX, Play, Plus, Trash2 } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { cx, IconButton, type MenuGroups, MoreMenu, type RowHandle, Still, useRowDrag } from '@/ui';
import type { Player } from '../playback/player/player.ts';
import { beforeOf, byWhom, moved, rowsOf, sameEntries } from './order.ts';
import type { FilmCard } from './useCards.ts';
import { useSwipeOut } from './useSwipeOut.ts';

export interface QueuePanelProps {
  player: Player;
  /** This account, to know what they added themselves. */
  me: string;
  /** Without a room: nobody else is told or moved by anything here. */
  alone?: boolean;
  cards: ReadonlyMap<string, FilmCard>;
}

/** The room says no, or nothing: after this long the list is again as the room has it. */
const AGREE_MS = 2_500;

/** One list: what was on, what is on now, and what comes next. All of it stays where it is until someone moves it, and
    everyone in the room may. */
export function QueuePanel({ player, me, alone, cards }: QueuePanelProps) {
  const { queue } = useStore(player.room);
  const [mine, setMine] = useState<{ rows: QueueItem[]; was: QueueState } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const nowAt = useRef<string | null>(null);
  useEffect(() => {
    if (!mine) return;
    const timer = setTimeout(() => setMine(null), AGREE_MS);
    return () => clearTimeout(timer);
  }, [mine]);
  const on = queue?.now?.id ?? null;
  // What's on is there to be seen, with a bit of the one before it.
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-current]');
    const box = list.current?.closest<HTMLElement>('.overflow-y-auto');
    if (!on || !row || !box || nowAt.current === on) return;
    const top =
      box.scrollTop + row.getBoundingClientRect().top - box.getBoundingClientRect().top - row.clientHeight / 2;
    box.scrollTo({ top, behavior: nowAt.current ? 'smooth' : 'instant' });
    nowAt.current = on;
  }, [on]);

  const all = queue ? rowsOf(queue) : [];
  const rows = mine && mine.was === queue && sameEntries(mine.rows, all) ? mine.rows : all;
  const at = rows.findIndex((item) => item.id === on);
  const move = (from: number, to: number) => {
    const next = moved(rows, from, to);
    const item = next[to];
    if (!item || !queue) return;
    setMine({ rows: next, was: queue });
    player.ask({ do: 'move', item: item.id, before: beforeOf(next, to) });
  };
  const drag = useRowDrag({
    count: rows.length,
    row: () => list.current?.firstElementChild?.clientHeight ?? 72,
    scroller: () => list.current?.closest<HTMLElement>('.overflow-y-auto') ?? null,
    onMove: move,
  });
  if (!queue) return null;
  const jump = (item: QueueItem) => player.ask({ do: 'jump', item: item.id });
  const out = (item: QueueItem) => player.ask({ do: 'remove', item: item.id });
  const added = (item: QueueItem) => (alone ? null : byWhom(item, me));
  const does = alone ? t('Play it now') : t('Play it now for everyone');
  const takeOut = (item: QueueItem) => ({
    label: t('Take out'),
    icon: Trash2,
    danger: true,
    onSelect: () => out(item),
  });
  if (!rows.length)
    return (
      <p className="mt-4 text-center text-label text-muted">
        {alone
          ? t('Nothing is on yet. What you add plays here.')
          : t('Nothing is on yet. What you add plays for everyone.')}
      </p>
    );
  return (
    <ul ref={list} aria-label={t('Queue')} className="pt-1">
      {rows.map((item, i) => (
        <Row
          key={item.id}
          item={item}
          card={cards.get(item.key)}
          sub={added(item)}
          handle={rows.length > 1 ? { of: drag.handle, at: i } : undefined}
          held={drag.dragging === i}
          moving={drag.dragging >= 0}
          shift={drag.shift(i)}
          {...(i === at
            ? { on: true }
            : {
                does,
                onPlay: () => jump(item),
                onOut: () => out(item),
                menu: [
                  [
                    { label: t('Play it now'), icon: Play, onSelect: () => jump(item) },
                    at >= 0 &&
                      i !== at + 1 && {
                        label: t('Play it next'),
                        icon: ArrowUpToLine,
                        // One from above leaves a gap, and the film that's on moves up into it.
                        onSelect: () => move(i, i < at ? at : at + 1),
                      },
                  ],
                  [takeOut(item)],
                ],
              })}
        />
      ))}
    </ul>
  );
}

export interface QueueActionsProps {
  player: Player;
  onAdd: () => void;
  /** Keeps all of it as a playlist. */
  onSave?: (() => void) | undefined;
}

/** Beside the name of the list: what is done with all of it, and a plus for more. */
export function QueueActions({ player, onAdd, onSave }: QueueActionsProps) {
  const { queue } = useStore(player.room);
  const some = Boolean(queue?.items.length || queue?.earlier.length);
  return (
    <>
      {some && (
        <MoreMenu
          name={t('the queue')}
          groups={[
            [
              onSave && { label: t('Save as a playlist'), icon: ListPlus, onSelect: onSave },
              {
                label: t('Empty the queue'),
                icon: ListX,
                danger: true,
                onSelect: () => player.ask({ do: 'clear' }),
              },
            ],
          ]}
        />
      )}
      <IconButton label={t('Add videos')} icon={Plus} onClick={onAdd} />
    </>
  );
}

function Row({
  item,
  card,
  sub,
  on,
  does,
  onPlay,
  onOut,
  menu,
  handle,
  held,
  moving,
  shift = 0,
}: {
  item: QueueItem;
  card: FilmCard | undefined;
  sub: ReactNode;
  on?: boolean;
  /** What a press does, for whoever can't see the list. */
  does?: string;
  onPlay?: () => void;
  onOut?: () => void;
  menu?: MenuGroups;
  handle?: { of: RowHandle; at: number } | undefined;
  held?: boolean;
  moving?: boolean;
  shift?: number;
}) {
  // Beside the film of a phone on its side there is little room, and the name needs most of it.
  const tight = useStage().layout === 'side';
  const swipe = useSwipeOut(tight, () => onOut?.());
  const gap = tight ? 'gap-2' : 'gap-3';
  const inside = (
    <>
      <span className={cx('aspect-video shrink-0 overflow-hidden rounded-field', tight ? 'w-16' : 'w-24')}>
        <Still title={item.title} src={card?.thumb ?? null} length={card?.length ?? null} bare size="fill" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="line-clamp-2 font-semibold text-label leading-5">{item.title}</span>
        {on ? (
          <span className="flex items-center gap-1.5 whitespace-nowrap font-semibold text-small">
            <Play size={12} fill="currentColor" aria-hidden />
            {t('Playing now')}
          </span>
        ) : (
          !tight && <span className="block truncate text-muted text-small">{sub}</span>
        )}
      </span>
    </>
  );
  return (
    <li
      aria-current={on || undefined}
      className={cx(
        'relative -mx-2 flex h-18 touch-pan-y items-center gap-1 rounded-film px-2',
        held ? 'z-1 bg-raised shadow-float' : moving && 'transition-transform duration-(--quick)',
        on && 'bg-raised',
      )}
      style={shift ? { transform: `translateY(${shift}px)` } : undefined}
      {...(onOut ? swipe : {})}
    >
      {onPlay ? (
        <button
          type="button"
          onClick={onPlay}
          className={cx('flex h-full min-w-0 flex-1 items-center rounded-field', gap)}
        >
          {inside}
          <span className="sr-only">. {does}</span>
        </button>
      ) : (
        <div className={cx('flex min-w-0 flex-1 items-center', gap)}>{inside}</div>
      )}
      {menu && <MoreMenu name={item.title} groups={menu} />}
      {handle && (
        <button
          type="button"
          data-row-handle
          aria-label={t('Move {title}. Up and down with the arrow keys', { title: item.title })}
          className="-mr-2 grid h-full w-11 shrink-0 cursor-grab touch-none place-items-center rounded-field text-faint active:cursor-grabbing"
          onPointerDown={(e) => handle.of.down(e, handle.at)}
          onPointerMove={handle.of.move}
          onPointerUp={handle.of.up}
          onPointerCancel={handle.of.cancel}
          onKeyDown={(e) => handle.of.key(e, handle.at)}
        >
          <GripVertical size={20} aria-hidden />
        </button>
      )}
    </li>
  );
}
