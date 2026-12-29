// Setting up your reactions: the bar as it looks over the video, and every emoji to
// choose from under it. Drag along the bar to reorder, drag one in from below, drag one
// off to remove it. Or tap: one on the bar and then one below swaps them, and with none
// picked the one below goes on the end.
import { EMOJI_CHOICES, oneEmoji } from '@sang/moments/emojis';
import { GripVertical } from 'lucide-react';
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, SegmentedControl } from '@/components/ui/primitives';
import { put, swapped, without } from './arrange';
import { reactionSettings, type BarOpacity, type BarSize } from './settings';
import { useSetupDrag } from './useSetupDrag';
import './bar.css';
import './setup.css';

const SIZES: { value: BarSize; label: string }[] = [{ value: 'sm', label: 'Compact' }, { value: 'md', label: 'Normal' }, { value: 'lg', label: 'Large' }];
const OPACITIES: { value: BarOpacity; label: string }[] = [{ value: 'subtle', label: 'Subtle' }, { value: 'medium', label: 'Medium' }, { value: 'solid', label: 'Solid' }];

export function ReactionsSetup() {
  const { emojis: bar, size, opacity } = useSyncExternalStore(reactionSettings.subscribe, reactionSettings.get);
  const setBar = (emojis: readonly string[]) => reactionSettings.set({ emojis });
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [said, setSaid] = useState('');                       // read out, for who can't see it move
  const box = useRef<HTMLDivElement>(null);
  const { drag, press, tap } = useSetupDrag(box, ({ emoji, onBar, at }) => {
    if (at >= 0) {
      setBar(put(bar, emoji, at));
      if (!onBar) setSaid(`${emoji} added`);
    } else if (onBar) remove(emoji);
  });
  const others = drag ? bar.filter((e) => e !== drag.emoji) : bar;
  const shown = !drag ? bar : drag.at < 0 ? others : put(bar, drag.emoji, drag.at);
  const off = Boolean(drag && drag.at < 0);
  useSliding(box, drag?.emoji);

  const remove = (emoji: string) => {
    if (bar.length < 2) { toast('The bar keeps at least one emoji'); return; }
    setBar(without(bar, emoji));
    setPicked(null);
    setSaid(`${emoji} removed`);
  };
  const choose = (emoji: string) => {
    if (bar.includes(emoji)) { setSaid(`${emoji} is on the bar already`); return false; }
    setBar(swapped(bar, picked, emoji));
    setSaid(picked ? `${emoji} in place of ${picked}` : `${emoji} added`);
    setPicked(null);
    return true;
  };
  const paste = (text: string) => {
    const emoji = oneEmoji(text);
    if (!emoji) return false;
    if (!choose(emoji)) toast(`${emoji} is on the bar already`);
    setTyped('');
    return true;
  };
  const move = (emoji: string, to: number) => { if (to >= 0 && to < bar.length) setBar(put(bar, emoji, to)); };

  return (
    <div className="sang-setup">
      <div className="sang-setup-stage">
        <div className="sang-bar-look" data-size={size} data-opacity={opacity}>
          <span className="sang-bar-cell" aria-hidden="true"><GripVertical /></span>
          <div ref={box} data-no-pull role="group" aria-label="Your reactions bar" className="sang-setup-bar sang-bar-list">
            {(drag && !drag.onBar ? [...bar, drag.emoji] : bar).map((e) => {
              const i = shown.indexOf(e);
              return (
                <button
                  key={e}
                  type="button"
                  className="sang-bar-cell"
                  data-on-bar={e}
                  data-dragged={drag?.emoji === e || undefined}
                  hidden={i < 0}
                  style={{ order: i }}
                  aria-label={`${e}, place ${i + 1} on the bar`}
                  aria-pressed={picked === e}
                  onPointerDown={(ev) => press(ev, e, bar.indexOf(e))}
                  onClick={tap(() => setPicked(picked === e ? null : e))}
                  onContextMenu={(ev) => ev.preventDefault()}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Delete' || ev.key === 'Backspace') remove(e);
                    else if (ev.key === 'ArrowLeft') move(e, i - 1);
                    else if (ev.key === 'ArrowRight') move(e, i + 1);
                    else return;
                    ev.preventDefault();
                    ev.stopPropagation();
                  }}
                >
                  <span>{e}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <p className="sang-setup-hint">
        {off ? (drag!.onBar ? 'Let go to remove it' : 'Drop it on the bar') : picked ? `Tap an emoji below to put it in place of ${picked}` : 'Drag to reorder, or drag one off to remove it'}
      </p>
      <p className="sr-only" aria-live="polite">{said}</p>

      <div className="sang-setup-label">Drag or tap one to add it</div>
      {/* Sideways it scrolls and upwards it drags, so neither gets in the other's way */}
      <div data-no-pull className="sang-setup-choices">
        {EMOJI_CHOICES.map((e) => {
          const on = bar.includes(e);
          return (
            <button
              key={e}
              type="button"
              aria-label={on ? `${e}, on the bar already` : `Add ${e}`}
              aria-disabled={on}
              data-dragged={drag?.emoji === e || undefined}
              onPointerDown={(ev) => { if (!on) press(ev, e, -1); }}
              onClick={tap(() => { choose(e); })}
              onContextMenu={(ev) => ev.preventDefault()}
            >
              {e}
            </button>
          );
        })}
      </div>

      <form
        className="sang-setup-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!paste(typed)) toast.error('Enter a single emoji');
        }}
      >
        <Input placeholder="Or type or paste any emoji" value={typed} onChange={(e) => { if (!paste(e.target.value)) setTyped(e.target.value); }} />
        <Button type="submit" variant="secondary">{picked ? 'Swap' : 'Add'}</Button>
      </form>

      <div className="sang-setup-looks">
        <div>
          <div className="sang-setup-label">Bar size</div>
          <SegmentedControl<BarSize> value={size} onChange={(v) => reactionSettings.set({ size: v })} options={SIZES} />
        </div>
        <div>
          <div className="sang-setup-label">Bar opacity</div>
          <SegmentedControl<BarOpacity> value={opacity} onChange={(v) => reactionSettings.set({ opacity: v })} options={OPACITIES} />
        </div>
      </div>

      {/* What's being dragged, over the finger so it can be seen */}
      {drag && (
        <span aria-hidden="true" className="sang-setup-dragged" data-off={(off && drag.onBar) || undefined} style={{ left: drag.x, top: drag.y - (drag.touch ? 34 : 0) }}>
          {drag.emoji}
        </span>
      )}
    </div>
  );
}

/** The ones that make room slide to their new places. (offsetLeft ignores the slide itself.) */
function useSliding(box: RefObject<HTMLElement | null>, dragged: string | undefined) {
  const was = useRef(new Map<string, [number, number]>());
  useLayoutEffect(() => {
    const now = new Map<string, [number, number]>();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const el of box.current?.querySelectorAll<HTMLElement>('[data-on-bar]') ?? []) {
      if (!el.offsetWidth) continue;
      const key = el.dataset.onBar!;
      const old = was.current.get(key);
      now.set(key, [el.offsetLeft, el.offsetTop]);
      if (!old || still || key === dragged || (old[0] === el.offsetLeft && old[1] === el.offsetTop)) continue;
      el.animate([{ transform: `translate(${old[0] - el.offsetLeft}px, ${old[1] - el.offsetTop}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
    }
    was.current = now;
  });
}
