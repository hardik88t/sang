// A room's queue, open: what plays now, then what comes next. Drag a video by
// its handle to move it, swipe it sideways to take it out (of the queue only),
// tap it to play it now.
import { useEffect, useRef, useState, type PointerEvent as Pointer } from 'react';
import { GripVertical, ListPlus, ListVideo, Play, Save, Trash2, X } from 'lucide-react';
import type { LibrarySource, QueueItem } from '@sang/core';
import { queueSource, movedTo } from '@/lib/queue';
import { coverIcon } from '@/components/library/items';
import { CoverThumb } from '@/components/library/CoverThumb';

const ROW = 64;

const thumbOf = (s: LibrarySource | null) => (s?.thumb ? [s.thumb] : []);

function Row({ item, index, dragging, shift, onHandle, onPlay, onRemove }: {
  item: QueueItem;
  index: number;
  dragging: boolean;
  shift: number;
  onHandle: { down: (e: Pointer, i: number) => void; move: (e: Pointer) => void; up: (e: Pointer) => void; cancel: (e: Pointer) => void; key: (i: number, by: number) => void };
  onPlay: () => void;
  onRemove: () => void;
}) {
  const swipe = useRef<{ id: number; x0: number; y0: number; t0: number; on: boolean } | null>(null);
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);
  const [settling, setSettling] = useState(false);
  const src = queueSource(item);

  const down = (e: Pointer<HTMLDivElement>) => {
    swiped.current = false;
    if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('[data-queue-handle]')) return;
    swipe.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, on: false };
    setSettling(false);
  };
  const move = (e: Pointer<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x0;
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
    const x = e.clientX - s.x0;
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
        className={`group absolute inset-0 flex touch-pan-y select-none items-center gap-1 pr-2 ${dragging ? 'rounded-xl bg-[var(--raised)] shadow-[var(--shadow)]' : 'bg-[var(--bg)] hover:bg-[var(--hover)]'}`}
      >
        <span
          role="button"
          tabIndex={0}
          data-queue-handle
          aria-label={`Move ${item.title}: drag, or press the up and down arrows`}
          title="Drag to move"
          onPointerDown={(e) => onHandle.down(e, index)}
          onPointerMove={onHandle.move}
          onPointerUp={onHandle.up}
          onPointerCancel={onHandle.cancel}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            e.stopPropagation();
            onHandle.key(index, e.key === 'ArrowUp' ? -1 : 1);
          }}
          className="grid h-full w-11 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-5 w-5" />
        </span>
        <button type="button" onClick={onPlay} aria-label={`Play ${item.title} now`} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
          <CoverThumb srcs={thumbOf(src)} name={item.title} icon={src ? coverIcon(src.type) : 'film'} small className="!w-20 shrink-0 !rounded-lg" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm font-medium leading-[18px]">{item.title}</span>
            {item.addedBy && <span className="block truncate text-[11px] text-muted-foreground">Added by {item.addedBy}</span>}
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
      </div>
    </li>
  );
}

export function QueuePanel({ items, now, leaving, canSave, onClose, onPlay, onRemove, onMove, onClear, onSave, onAdd }: {
  items: QueueItem[];
  now: { title: string; source: LibrarySource | null; thumb?: string | null } | null;
  leaving?: boolean;
  canSave: boolean;
  onClose: () => void;
  /** Play this one now; `index` is its place in the queue. */
  onPlay: (item: QueueItem, index: number) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onClear: () => void;
  onSave: () => void;
  onAdd: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; from: number; y0: number; y: number; s0: number; frame: number } | null>(null);
  const pull = useRef<{ id: number; y0: number } | null>(null);
  const [at, setAt] = useState<{ from: number; dy: number } | null>(null);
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
  useEffect(() => () => { if (drag.current) cancelAnimationFrame(drag.current.frame); }, []);

  const place = (id: string) => (order ? order.indexOf(id) : -1);
  const shown = (order ? [...items].sort((a, b) => place(a.id) - place(b.id)) : items).filter((q) => !gone.includes(q.id));
  const landing = (from: number, dy: number) => Math.max(0, Math.min(shown.length - 1, from + Math.round(dy / ROW)));
  const over = at ? landing(at.from, at.dy) : -1;

  const dyOf = (d: NonNullable<typeof drag.current>) => d.y - d.y0 + (scroller.current?.scrollTop ?? 0) - d.s0;
  const follow = () => {
    const d = drag.current;
    if (d) setAt({ from: d.from, dy: dyOf(d) });
  };
  // Held near an edge of a long queue, it scrolls.
  const edge = () => {
    const d = drag.current;
    const el = scroller.current;
    if (!d || !el) return;
    const r = el.getBoundingClientRect();
    const by = d.y < r.top + 44 ? -7 : d.y > r.bottom - 44 ? 7 : 0;
    if (by) {
      el.scrollTop += by;
      follow();
    }
    d.frame = requestAnimationFrame(edge);
  };
  const moveTo = (from: number, to: number) => {
    const a = shown[from];
    const b = shown[to];
    if (!a || !b || from === to) return;
    setOrder(movedTo(shown.map((q) => q.id), from, to));
    onMove(items.indexOf(a), items.indexOf(b));
  };
  const handle = {
    down: (e: Pointer, i: number) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, from: i, y0: e.clientY, y: e.clientY, s0: scroller.current?.scrollTop ?? 0, frame: 0 };
      drag.current.frame = requestAnimationFrame(edge);
      setAt({ from: i, dy: 0 });
      navigator.vibrate?.(10);
    },
    move: (e: Pointer) => {
      if (drag.current?.id !== e.pointerId) return;
      drag.current.y = e.clientY;
      follow();
    },
    up: (e: Pointer) => {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      cancelAnimationFrame(d.frame);
      d.y = e.clientY;
      const to = landing(d.from, dyOf(d));
      drag.current = null;
      setAt(null);
      moveTo(d.from, to);
    },
    cancel: (e: Pointer) => {
      if (drag.current?.id !== e.pointerId) return;
      cancelAnimationFrame(drag.current.frame);
      drag.current = null;
      setAt(null);
    },
    key: (i: number, by: number) => moveTo(i, i + by),
  };

  // Pull its top edge down to put it away.
  const pullMove = (e: Pointer) => {
    if (pull.current?.id !== e.pointerId || !box.current) return;
    box.current.style.setProperty('--drag', `${Math.max(0, e.clientY - pull.current.y0)}px`);
  };
  const pullEnd = (e: Pointer) => {
    const p = pull.current;
    if (p?.id !== e.pointerId || !box.current) return;
    pull.current = null;
    if (e.type === 'pointerup' && e.clientY - p.y0 > 60) onClose();
    else box.current.style.removeProperty('--drag');
  };

  return (
    <section ref={box} aria-label="Queue" className={`sang-watch-queue ${leaving ? 'is-leaving' : ''} flex min-h-0 min-w-0 flex-col overflow-hidden bg-background`}>
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pull.current = { id: e.pointerId, y0: e.clientY };
        }}
        onPointerMove={pullMove}
        onPointerUp={pullEnd}
        onPointerCancel={pullEnd}
        className="sang-sheet-top shrink-0 touch-none select-none border-b border-border"
      >
        <div className="sang-sheet-grip mx-auto mt-2 h-1 w-9 rounded-full bg-[var(--chip-hover)]" aria-hidden />
        <div className="flex h-12 items-center gap-1 pl-4 pr-1.5">
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold">
            Queue <span className="text-sm font-normal text-muted-foreground">· {shown.length}</span>
          </h2>
          <button type="button" onClick={onAdd} title="Add videos" aria-label="Add videos" className="sang-icon-btn !h-10 !w-10">
            <ListPlus className="h-5 w-5" />
          </button>
          {canSave && (
            <button type="button" onClick={onSave} title="Save the queue as a playlist" className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--chip)] px-3 text-[13px] font-medium hover:bg-[var(--chip-hover)]">
              <Save className="h-4 w-4" /> Save
            </button>
          )}
          <button type="button" onClick={onClose} title="Close the queue" aria-label="Close the queue" className="sang-icon-btn !h-10 !w-10">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        {now && (
          <div className="flex h-16 items-center gap-1 bg-[var(--chip)] pr-3" aria-current="true">
            <span className="grid w-11 shrink-0 place-items-center text-[var(--coral)]"><Play className="h-4 w-4" fill="currentColor" /></span>
            <CoverThumb srcs={now.thumb ? [now.thumb] : thumbOf(now.source)} name={now.title} icon={now.source ? coverIcon(now.source.type) : 'film'} small className="!w-20 shrink-0 !rounded-lg" />
            <span className="ml-2 min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-medium leading-[18px]">{now.title}</span>
              <span className="block text-[11px] text-[var(--coral)]">Playing now</span>
            </span>
          </div>
        )}
        <div className="flex h-10 items-center justify-between pl-4 pr-2">
          <span className="text-xs font-medium text-muted-foreground">Next in the queue</span>
          <button type="button" onClick={onClear} className="h-9 cursor-pointer rounded-full px-3 text-xs font-medium text-muted-foreground hover:bg-[var(--hover)] hover:text-foreground">
            Clear
          </button>
        </div>
        <ul className="m-0 p-0">
          {shown.map((q, i) => (
            <Row
              key={q.id}
              item={q}
              index={i}
              dragging={at?.from === i}
              shift={!at ? 0 : at.from === i ? at.dy : i > at.from && i <= over ? -ROW : i < at.from && i >= over ? ROW : 0}
              onHandle={handle}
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
