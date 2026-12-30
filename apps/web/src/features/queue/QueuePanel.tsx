import type { QueueItem } from '@sang/protocol';
import { t } from '@sang/words';
import { ArrowUpToLine, GripVertical, History, ListPlus, ListX, Play, Plus, Trash2 } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { useStage } from '@/screens/room/stage.ts';
import { Button, count, cx, type MenuGroups, MoreMenu, type RowHandle, Still, useRowDrag } from '@/ui';
import type { Player } from '../playback/player/player.ts';
import { beforeOf, byWhom, moved, sameEntries } from './order.ts';
import type { FilmCard } from './useCards.ts';
import { useSwipeOut } from './useSwipeOut.ts';

export interface QueuePanelProps {
  player: Player;
  /** This account, to know what they added themselves. */
  me: string;
  /** Without a room: nobody else is told or moved by anything here. */
  alone?: boolean;
  cards: ReadonlyMap<string, FilmCard>;
  onAdd: () => void;
  /** Keeps what's on and what waits as a playlist. */
  onSave?: (() => void) | undefined;
}

/** The room says no, or nothing: after this long the list is again as the room has it. */
const AGREE_MS = 2_500;

/** What is on, what comes next, and what was on before. Everyone in the room may change it. */
export function QueuePanel({ player, me, alone, cards, onAdd, onSave }: QueuePanelProps) {
  const { queue } = useStore(player.room);
  const [mine, setMine] = useState<{ rows: QueueItem[]; was: readonly QueueItem[] } | null>(null);
  const [before, setBefore] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!mine) return;
    const timer = setTimeout(() => setMine(null), AGREE_MS);
    return () => clearTimeout(timer);
  }, [mine]);

  const items = queue?.items ?? [];
  const rows = mine && mine.was === items && sameEntries(mine.rows, items) ? mine.rows : items;
  const move = (from: number, to: number) => {
    const next = moved(rows, from, to);
    const item = next[to];
    if (!item) return;
    setMine({ rows: next, was: items });
    player.ask({ do: 'move', item: item.id, before: beforeOf(next, to) });
  };
  const drag = useRowDrag({
    count: rows.length,
    row: () => list.current?.firstElementChild?.clientHeight ?? 72,
    scroller: () => list.current?.closest<HTMLElement>('.overflow-y-auto') ?? null,
    onMove: move,
  });
  if (!queue) return null;
  const { now, earlier } = queue;
  const jump = (item: QueueItem) => player.ask({ do: 'jump', item: item.id });
  const added = (item: QueueItem) => (alone ? null : byWhom(item, me));
  const does = alone ? t('Play it now') : t('Play it now for everyone');
  return (
    <div className="flex flex-col gap-1 pt-3">
      <Button look={now ? 'plain' : 'main'} wide icon={Plus} onClick={onAdd}>
        {t('Add videos')}
      </Button>
      {earlier.length > 0 && (
        <button
          type="button"
          aria-expanded={before}
          onClick={() => setBefore(!before)}
          className="mt-2 flex h-11 items-center gap-3 rounded-field text-left text-label text-muted mouse:hover:text-text"
        >
          <History size={18} aria-hidden />
          {before
            ? t('Hide what was on before ({n})', { n: earlier.length })
            : t('Show what was on before ({n})', { n: earlier.length })}
        </button>
      )}
      {before && (
        <ul aria-label={t('Earlier')} className="opacity-70">
          {earlier.map((item) => (
            <Row
              key={item.id}
              item={item}
              card={cards.get(item.key)}
              sub={t('Play it again')}
              does={does}
              onPlay={() => jump(item)}
            />
          ))}
        </ul>
      )}
      {now && (
        <section aria-label={t('Playing now')} className="mt-2">
          <h3 className="mb-1 font-semibold text-muted text-small">{t('Playing now')}</h3>
          <ul>
            <Row item={now} card={cards.get(now.key)} sub={added(now)} on />
          </ul>
        </section>
      )}
      {rows.length > 0 ? (
        <section aria-label={t('Next')} className="mt-2">
          <div className="flex min-h-9 items-center">
            <h3 className="flex-1 font-semibold text-muted text-small">
              {t('Next')} · {count(rows.length, 'video')}
            </h3>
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
              className="-mr-2"
            />
          </div>
          <ul ref={list}>
            {rows.map((item, i) => (
              <Row
                key={item.id}
                item={item}
                card={cards.get(item.key)}
                sub={added(item)}
                does={does}
                onPlay={() => jump(item)}
                onOut={() => player.ask({ do: 'remove', item: item.id })}
                handle={rows.length > 1 ? { of: drag.handle, at: i } : undefined}
                held={drag.dragging === i}
                moving={drag.dragging >= 0}
                shift={drag.shift(i)}
                menu={[
                  [
                    { label: t('Play it now'), icon: Play, onSelect: () => jump(item) },
                    i > 0 && { label: t('Play it next'), icon: ArrowUpToLine, onSelect: () => move(i, 0) },
                  ],
                  [
                    {
                      label: t('Take out'),
                      icon: Trash2,
                      danger: true,
                      onSelect: () => player.ask({ do: 'remove', item: item.id }),
                    },
                  ],
                ]}
              />
            ))}
          </ul>
        </section>
      ) : (
        <p className="mt-4 text-center text-label text-muted">
          {now
            ? t('Nothing comes after this yet.')
            : alone
              ? t('Nothing is on yet. What you add plays here.')
              : t('Nothing is on yet. What you add plays for everyone.')}
        </p>
      )}
    </div>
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
  const { layout } = useStage();
  const swipe = useSwipeOut(layout === 'side', () => onOut?.());
  const inside = (
    <>
      <span className="aspect-video w-24 shrink-0 overflow-hidden rounded-field">
        <Still title={item.title} src={card?.thumb ?? null} length={card?.length ?? null} bare size="fill" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="line-clamp-2 font-semibold text-label leading-5">{item.title}</span>
        <span className="block truncate text-muted text-small">{sub}</span>
      </span>
    </>
  );
  return (
    <li
      className={cx(
        'relative -mx-2 flex h-18 touch-pan-y items-center gap-1 rounded-film px-2',
        held ? 'z-1 bg-raised shadow-float' : moving && 'transition-transform duration-(--quick)',
        on && 'bg-raised',
      )}
      style={shift ? { transform: `translateY(${shift}px)` } : undefined}
      {...(onOut ? swipe : {})}
    >
      {onPlay ? (
        <button type="button" onClick={onPlay} className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-field">
          {inside}
          <span className="sr-only">. {does}</span>
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">{inside}</div>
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
