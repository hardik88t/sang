// A room's queue, open: what plays now, then what comes next. Drag a video by
// its handle to move it, swipe it sideways to take it out (of the queue only),
// tap it to play it now. Beside the video a swipe to the right closes the whole
// window, so there only a swipe to the left takes a video out.
import { useEffect, useRef, useState, type PointerEvent as Pointer } from 'react';
import { Bookmark, EllipsisVertical, ListVideo, Play, Plus, Trash2, X } from 'lucide-react';
import type { LibrarySource, QueueItem } from '@sang/core';
import { keyOfLink, queueSource, movedTo } from '@/lib/queue';
import { useWatched } from '@/lib/watched';
import type { SideSwipe } from '@/lib/sideSwipe';
import { useRowDrag, type RowHandle as Handle } from '@/lib/useRowDrag';
import { usePullDown } from '@/lib/usePullDown';
import { RowHandle } from '@/components/RowHandle';
import { coverIcon } from '@/components/library/items';
import { CoverThumb } from '@/components/library/CoverThumb';

const ROW = 74;
const PICTURE = '!w-[104px] shrink-0 !rounded-lg';

const thumbOf = (s: LibrarySource | null) => (s?.thumb ? [s.thumb] : []);

function Row({ item, index, mine, leftOnly, dragging, shift, onHandle, onPlay, onRemove }: {
  item: QueueItem;
  index: number;
  mine: boolean;
  leftOnly: boolean;
  dragging: boolean;
  shift: number;
  onHandle: Handle;
  onPlay: () => void;
  onRemove: () => void;
}) {
  const watched = useWatched();
  const swipe = useRef<{ id: number; x0: number; y0: number; t0: number; on: boolean } | null>(null);
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);
  const [settling, setSettling] = useState(false);
  const src = queueSource(item);

  const down = (e: Pointer<HTMLDivElement>) => {
    swiped.current = false;
    if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('[data-row-handle]')) return;
    swipe.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, on: false };
    setSettling(false);
  };
  const move = (e: Pointer<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const x = leftOnly ? Math.min(0, e.clientX - s.x0) : e.clientX - s.x0;
    const y = Math.abs(e.clientY - s.y0);
    if (!s.on) {
      if (y > 10 && y > Math.abs(x)) { swipe.current = null; return; }
      if (Math.abs(x) < 10) return;
      s.on = true;
      swiped.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDx(x);
  };
  const up = (e: Pointer<HTMLDivElement>, keep = false) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s?.on) return;
    const x = leftOnly ? Math.min(0, e.clientX - s.x0) : e.clientX - s.x0;
    const w = e.currentTarget.clientWidth;
    const fast = Math.abs(x) > 40 && Math.abs(x) / Math.max(1, e.timeStamp - s.t0) > 0.6;
    setSettling(true);
    if (!keep && (Math.abs(x) > w * 0.38 || fast)) {
      setDx(Math.sign(x) * w);
      window.setTimeout(onRemove, 150);
    } else {
      setDx(0);
    }
  };

  return (
    <li
      data-queue-row={index}
      className={`relative list-none ${dragging ? 'z-10' : ''}`}
      style={{ height: ROW, transform: shift ? `translateY(${shift}px)` : undefined, transition: dragging ? undefined : 'transform 160ms ease-out' }}
    >
      {dx !== 0 && (
        <div className={`absolute inset-0 flex items-center bg-[var(--bad-soft)] px-5 text-[var(--bad)] ${dx > 0 ? 'justify-start' : 'justify-end'}`} aria-hidden>
          <Trash2 className="h-5 w-5" />
        </div>
      )}
      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => up(e)}
        onPointerCancel={(e) => up(e, true)}
        onClickCapture={(e) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false; } }}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: settling ? 'transform 150ms ease-out' : undefined }}
        className={`group absolute inset-0 flex touch-pan-y select-none items-center pl-4 pr-1 ${dragging ? 'rounded-xl bg-[var(--raised)] shadow-[var(--shadow)]' : 'bg-[var(--bg)] hover:bg-[var(--hover)]'}`}
      >
        <button type="button" onClick={onPlay} aria-label={`Play ${item.title} now`} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
          <CoverThumb srcs={thumbOf(src)} name={item.title} icon={src ? coverIcon(src.type) : 'film'} pct={watched(item.movie || (item.url ? keyOfLink(item.url) : null))} small className={PICTURE} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 break-words text-sm font-medium leading-[19px]">{item.title}</span>
            {item.addedBy && <span className="mt-0.5 block truncate text-xs text-muted-foreground">Added by {mine ? 'you' : item.addedBy}</span>}
          </span>
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${item.title} from the queue`}
          title="Remove from the queue"
          className="sang-icon-btn !h-9 !w-9 text-muted-foreground [@media(pointer:coarse)]:sr-only"
        >
          <X className="h-4 w-4" />
        </button>
        <RowHandle name={item.title} index={index} on={onHandle} />
      </div>
    </li>
  );
}

export function QueuePanel({ items, before = [], onPlayBefore, now, leaving, side, me, canSave, onClose, onPlay, onRemove, onMove, onMore, onSave, onAdd }: {
  items: QueueItem[];
  /** The playlist's videos before the playing one, in order: tap one to play it. */
  before?: Array<Pick<QueueItem, 'movie' | 'url' | 'title'>>;
  onPlayBefore?: (index: number) => void;
  now: { title: string; source: LibrarySource | null; thumb?: string | null } | null;
  leaving?: boolean;
  /** Beside the video in fullscreen: a swipe to the side closes it, not a pull down or an X. */
  side?: SideSwipe | null;
  /** One more button in its top row. */
  /** This person's name, as the queue has it. */
  me?: string | null;
  canSave: boolean;
  onClose: () => void;
  /** Play this one now; `index` is its place in the queue. */
  onPlay: (item: QueueItem, index: number) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  /** The ⋮ menu, which the page draws: a window can't open inside a moving panel. */
  onMore: () => void;
  onSave: () => void;
  onAdd: () => void;
}) {
  const watched = useWatched();
  const box = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // The new order shows at once; the room's own answer takes over when it comes.
  const [order, setOrder] = useState<string[] | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const ids = items.map((q) => q.id).join();
  useEffect(() => { setOrder(null); }, [ids]);
  useEffect(() => {
    if (!order) return;
    const t = window.setTimeout(() => setOrder(null), 2500);
    return () => window.clearTimeout(t);
  }, [order]);

  const place = (id: string) => (order ? order.indexOf(id) : -1);
  const shown = (order ? [...items].sort((a, b) => place(a.id) - place(b.id)) : items).filter((q) => !gone.includes(q.id));
  const moveTo = (from: number, to: number) => {
    const a = shown[from];
    const b = shown[to];
    if (!a || !b || from === to) return;
    setOrder(movedTo(shown.map((q) => q.id), from, to));
    onMove(items.indexOf(a), items.indexOf(b));
  };
  const drag = useRowDrag({ count: shown.length, row: () => ROW, scroller: () => scroller.current, onMove: moveTo });

  usePullDown(box, onClose, !side);

  return (
    <section ref={box} aria-label="Queue" {...(side || {})} className={`sang-watch-queue ${leaving ? 'is-leaving' : ''} ${side ? 'touch-pan-y' : ''} flex min-h-0 min-w-0 flex-col overflow-hidden bg-background`}>
      <div className="sang-sheet-top shrink-0 touch-none select-none border-b border-border">
        <div className="sang-sheet-grip mx-auto mt-3 h-1 w-9 rounded-full bg-[var(--chip-hover)]" aria-hidden />
        <div className="flex h-12 items-center pl-4 pr-1">
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold">
            Queue <span className="ml-1 text-xs font-normal text-muted-foreground">{shown.length} {shown.length === 1 ? 'video' : 'videos'}</span>
          </h2>
          <button type="button" onClick={onAdd} title="Add videos" aria-label="Add videos" className="sang-icon-btn !h-10 !w-10">
            <Plus className="h-5 w-5" />
          </button>
          {canSave && (
            <button type="button" onClick={onSave} title="Save the queue as a playlist" aria-label="Save the queue as a playlist" className="sang-icon-btn !h-10 !w-10">
              <Bookmark className="h-5 w-5" />
            </button>
          )}
          <button type="button" onClick={onMore} title="More" aria-label="More for the queue" aria-haspopup="dialog" className="sang-icon-btn !h-10 !w-10">
            <EllipsisVertical className="h-5 w-5" />
          </button>
          {!side && (
            <button type="button" onClick={onClose} title="Close the queue" aria-label="Close the queue" className="sang-icon-btn !h-10 !w-10">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      <div ref={scroller} data-pull-list className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${side ? 'touch-pan-y' : ''}`} style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        {before.length > 0 && (
          <ul className="m-0 p-0" aria-label="Earlier in the playlist">
            {before.map((b, i) => (
              <li key={`${i}-${b.movie || b.url}`} className="list-none">
                <button type="button" onClick={() => onPlayBefore?.(i)} aria-label={`Play ${b.title}`} className="flex w-full cursor-pointer items-center gap-3 px-4 text-left opacity-70 hover:bg-[var(--hover)] hover:opacity-100" style={{ height: ROW }}>
                  <CoverThumb srcs={thumbOf(queueSource(b))} name={b.title} icon={queueSource(b) ? coverIcon(queueSource(b)!.type) : 'film'} pct={watched(b.movie || (b.url ? keyOfLink(b.url) : null))} small className={PICTURE} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 break-words text-sm font-medium leading-[19px]">{b.title}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">Earlier</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {now && (
          <div className="flex items-center gap-3 bg-[var(--chip)] px-4" style={{ height: ROW }} aria-current="true">
            <CoverThumb
              srcs={now.thumb ? [now.thumb] : thumbOf(now.source)}
              name={now.title}
              icon={now.source ? coverIcon(now.source.type) : 'film'}
              small
              className={PICTURE}
              overlay={<span className="absolute inset-0 grid place-items-center bg-black/55 text-[var(--coral)]"><Play className="h-5 w-5" fill="currentColor" /></span>}
            />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-words text-sm font-medium leading-[19px]">{now.title}</span>
              <span className="mt-0.5 block text-xs text-[var(--coral)]">Playing now</span>
            </span>
          </div>
        )}
        <ul className="m-0 p-0">
          {shown.map((q, i) => (
            <Row
              key={q.id}
              item={q}
              index={i}
              mine={Boolean(me) && q.addedBy === me}
              leftOnly={Boolean(side)}
              dragging={drag.dragging === i}
              shift={drag.shift(i)}
              onHandle={drag.handle}
              onPlay={() => onPlay(q, items.indexOf(q))}
              onRemove={() => {
                setGone((g) => [...g, q.id]);
                window.setTimeout(() => setGone((g) => g.filter((x) => x !== q.id)), 3000);
                onRemove(q.id);
              }}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The line above the chat while a queue waits: what's next, and the way in. */
export function NextInQueue({ items, onOpen }: { items: QueueItem[]; onOpen: () => void }) {
  if (!items.length) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open the queue: ${items.length} ${items.length === 1 ? 'video' : 'videos'}, next is ${items[0]!.title}`}
      className="flex h-11 w-full shrink-0 cursor-pointer items-center gap-2.5 border-b border-border px-4 text-left text-[13px] hover:bg-[var(--hover)]"
    >
      <ListVideo className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate"><span className="text-muted-foreground">Next:</span> <b className="font-medium">{items[0]!.title}</b></span>
      <span className="shrink-0 text-xs text-muted-foreground">{items.length} in queue</span>
    </button>
  );
}
