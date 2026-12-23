// Setting up your reactions: the bar as it looks over the video, and every
// emoji to choose from under it. Drag along the bar to reorder, drag one in
// from below, drag one off to remove it. Or tap: one on the bar and then one
// below swaps them, and with none picked the one below goes on the end.
import { useLayoutEffect, useRef, useState, type PointerEvent as Pointer } from 'react';
import { GripVertical } from 'lucide-react';
import { EMOJI_CHOICES, oneEmoji } from '@sang/core';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, SegmentedControl } from '@/components/ui/primitives';
import { emojiBarLook, myBar, setBar, usePrefs, type EmojiBarOpacity, type EmojiBarSize } from '@/lib/prefs';

const START = 7;        // px before a press becomes a drag
const NEAR = 16;        // px around the bar that still count as on it

interface Drag { emoji: string; from: number; at: number; x: number; y: number; touch: boolean }

export function ReactionsSetup() {
  const [prefs, setPref] = usePrefs();
  const bar = myBar(prefs);
  const look = emojiBarLook(prefs);
  const [picked, setPicked] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const [said, setSaid] = useState('');
  // `from`: its place on the bar, or -1 from below. `at`: the place it would go, or -1 off the bar.
  const [drag, setDrag] = useState<Drag | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  // The bar as it is right now, the dragged one in its new place.
  const others = drag ? bar.filter((e) => e !== drag.emoji) : bar;
  const shown = drag && drag.at >= 0 ? [...others.slice(0, drag.at), drag.emoji, ...others.slice(drag.at)] : others;
  const off = Boolean(drag && drag.at < 0);

  // The rest slide to their new places. (offsetLeft ignores the slide itself.)
  const was = useRef(new Map<string, [number, number]>());
  useLayoutEffect(() => {
    const now = new Map<string, [number, number]>();
    for (const el of box.current?.querySelectorAll<HTMLElement>('[data-on-bar]') ?? []) {
      if (!el.offsetWidth) continue;
      const key = el.dataset.onBar!;
      const old = was.current.get(key);
      now.set(key, [el.offsetLeft, el.offsetTop]);
      if (old && (old[0] !== el.offsetLeft || old[1] !== el.offsetTop) && key !== drag?.emoji && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        el.animate([{ transform: `translate(${old[0] - el.offsetLeft}px, ${old[1] - el.offsetTop}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
      }
    }
    was.current = now;
  });

  // Which place on the bar is under the finger: -1 when it's off it.
  const placeAt = (x: number, y: number, inside: boolean) => {
    const b = box.current!;
    const r = b.getBoundingClientRect();
    if (x < r.left - NEAR || x > r.right + NEAR || y < r.top - NEAR || y > r.bottom + NEAR) return -1;
    const cells = [...b.querySelectorAll<HTMLElement>('[data-on-bar]')].filter((el) => el.offsetWidth).sort((p, q) => Number(p.style.order) - Number(q.style.order));
    let best = 0;
    let least = Infinity;
    cells.forEach((el, i) => {
      const far = Math.hypot(x - r.left - el.offsetLeft - el.offsetWidth / 2, (y - r.top - el.offsetTop - el.offsetHeight / 2) * 2);
      if (far < least) { least = far; best = i; }
    });
    const last = cells.at(-1);
    return !inside && last && best === cells.length - 1 && x > r.left + last.offsetLeft + last.offsetWidth / 2 ? cells.length : best;
  };

  const press = (e: Pointer, emoji: string, from: number) => {
    if (drag || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    dragged.current = false;
    if (from < 0 && bar.includes(emoji)) return;
    const { pointerId, clientX, clientY } = e;
    const touch = e.pointerType !== 'mouse';
    let now: Drag | null = null;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!now) {
        if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) < START) return;
        dragged.current = true;
        setPicked(null);
        navigator.vibrate?.(10);
        now = { emoji, from, at: from, x: 0, y: 0, touch };
      }
      ev.preventDefault();
      now = { ...now, at: placeAt(ev.clientX, ev.clientY, now.at >= 0), x: ev.clientX, y: ev.clientY };
      setDrag(now);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const d = now;
      if (!d) return;
      setDrag(null);
      if (ev.type !== 'pointerup') return;
      const rest = bar.filter((x) => x !== emoji);
      if (d.at >= 0) {
        setBar([...rest.slice(0, d.at), emoji, ...rest.slice(d.at)]);
        if (from < 0) setSaid(`${emoji} added`);
      } else if (from >= 0) remove(emoji);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const remove = (emoji: string) => {
    if (bar.length < 2) { toast('The bar keeps at least one emoji'); return; }
    setBar(bar.filter((x) => x !== emoji));
    setPicked(null);
    setSaid(`${emoji} removed`);
  };
  const choose = (emoji: string) => {
    if (bar.includes(emoji)) { setSaid(`${emoji} is on the bar already`); return false; }
    setBar(picked ? bar.map((x) => (x === picked ? emoji : x)) : [...bar, emoji]);
    setSaid(picked ? `${emoji} in place of ${picked}` : `${emoji} added`);
    setPicked(null);
    return true;
  };
  // A drag ends in a click too, which isn't a tap.
  const tap = (fn: () => void) => () => { if (dragged.current) dragged.current = false; else fn(); };

  const paste = (text: string) => {
    const emoji = oneEmoji(text);
    if (!emoji) return false;
    if (!choose(emoji)) toast(`${emoji} is on the bar already`);
    setCustom('');
    return true;
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="sang-bar-stage flex justify-center rounded-xl p-3">
          <div className={`flex items-start gap-0.5 rounded-2xl border border-white/15 p-1 shadow-xl backdrop-blur-md ${look.back}`}>
            <span aria-hidden="true" className={`grid shrink-0 place-items-center text-white/70 ${look.size}`}><GripVertical className="h-5 w-5" /></span>
            <div ref={box} data-no-pull role="group" aria-label="Your reactions bar" className="relative flex flex-wrap gap-0.5">
              {(drag?.from === -1 ? [...bar, drag.emoji] : bar).map((e) => {
                const i = shown.indexOf(e);
                return (
                  <button
                    key={e}
                    type="button"
                    data-on-bar={e}
                    style={{ order: i }}
                    aria-label={`${e}, place ${i + 1} on the bar`}
                    aria-pressed={picked === e}
                    onPointerDown={(ev) => press(ev, e, bar.indexOf(e))}
                    onClick={tap(() => setPicked(picked === e ? null : e))}
                    onContextMenu={(ev) => ev.preventDefault()}
                    onKeyDown={(ev) => {
                      const by = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0;
                      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); remove(e); return; }
                      if (!by) return;
                      ev.preventDefault();
                      ev.stopPropagation();
                      if (i + by < 0 || i + by >= bar.length) return;
                      const next = bar.filter((x) => x !== e);
                      next.splice(i + by, 0, e);
                      setBar(next);
                    }}
                    className={`shrink-0 cursor-grab touch-none select-none place-items-center rounded-full transition-opacity ${look.size} ${i < 0 ? 'hidden' : 'grid'} ${drag?.emoji === e ? 'bg-white/15 [&>span]:opacity-30' : picked === e ? 'bg-white/25' : 'hover:bg-white/15'}`}
                  >
                    <span>{e}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <p className="text-center text-[13px] text-muted-foreground">
          {off && drag!.from >= 0 ? 'Let go to remove it' : off ? 'Drop it on the bar' : picked ? `Tap an emoji below to put it in place of ${picked}` : 'Drag to reorder, or drag one off to remove it'}
        </p>
        <p className="sr-only" aria-live="polite">{said}</p>
      </div>

      {/* Sideways it scrolls and upwards it drags, so neither gets in the other's way */}
      <div className="space-y-1.5">
        <div className="text-[13px] font-medium">Drag or tap one to add it</div>
        <div data-no-pull data-emoji-choices className="no-scrollbar -mx-5 grid grid-flow-col grid-rows-3 gap-1 overflow-x-auto overscroll-x-contain px-5 pointer-fine:mx-0 pointer-fine:flex pointer-fine:flex-wrap pointer-fine:px-0">
          {EMOJI_CHOICES.map((e) => {
            const on = bar.includes(e);
            return (
              <button
                key={e}
                type="button"
                aria-label={on ? `${e}, on the bar already` : `Add ${e}`}
                aria-disabled={on}
                onPointerDown={(ev) => press(ev, e, -1)}
                onClick={tap(() => { choose(e); })}
                onContextMenu={(ev) => ev.preventDefault()}
                className={`grid h-10 w-10 touch-pan-x select-none place-items-center rounded-lg text-2xl ${on || drag?.emoji === e ? 'cursor-default opacity-30' : 'cursor-grab hover:bg-[var(--hover)]'}`}
              >
                {e}
              </button>
            );
          })}
        </div>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!paste(custom)) toast.error('Enter a single emoji');
        }}
      >
        <Input placeholder="Or type or paste any emoji" value={custom} onChange={(e) => { if (!paste(e.target.value)) setCustom(e.target.value); }} />
        <Button type="submit" variant="secondary" className="h-10 shrink-0">{picked ? 'Swap' : 'Add'}</Button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <div className="text-[13px] font-medium">Bar size</div>
          <SegmentedControl<EmojiBarSize>
            value={prefs.emojiBarSize}
            onChange={(v) => setPref('emojiBarSize', v)}
            options={[{ value: 'sm', label: 'Compact' }, { value: 'md', label: 'Normal' }, { value: 'lg', label: 'Large' }]}
          />
        </div>
        <div className="space-y-1.5">
          <div className="text-[13px] font-medium">Bar opacity</div>
          <SegmentedControl<EmojiBarOpacity>
            value={prefs.emojiBarOpacity}
            onChange={(v) => setPref('emojiBarOpacity', v)}
            options={[{ value: 'subtle', label: 'Subtle' }, { value: 'medium', label: 'Medium' }, { value: 'solid', label: 'Solid' }]}
          />
        </div>
      </div>

      {/* What's being dragged, over the finger so it can be seen */}
      {drag && (
        <span
          aria-hidden="true"
          className={`pointer-events-none fixed z-[90] -translate-x-1/2 -translate-y-1/2 text-[34px] leading-none drop-shadow-lg ${off && drag.from >= 0 ? 'opacity-60' : ''}`}
          style={{ left: drag.x, top: drag.y - (drag.touch ? 34 : 0) }}
        >
          {drag.emoji}
        </span>
      )}
    </div>
  );
}
