// Setting up your reactions: the bar as it looks over the video, and every emoji to
// choose from under it. Drag along the bar to reorder, drag one in from below, drag one
// off to remove it. Or tap: one on the bar and then one below swaps them, and with none
// picked the one below goes on the end.

import { EMOJI_CHOICES, oneEmoji } from '@sang/moments/emojis';
import { type Phrase, t } from '@sang/words';
import { GripVertical } from 'lucide-react';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { Button, Field, Segments } from '@/ui';
import { put, swapped, without } from './arrange.ts';
import { type BarOpacity, type BarSize, reactionSettings } from './settings.ts';
import { useSetupDrag } from './useSetupDrag.ts';
import './bar.css';
import './setup.css';

const SIZES: { value: BarSize; label: Phrase }[] = [
  { value: 'sm', label: 'Compact' },
  { value: 'md', label: 'Normal' },
  { value: 'lg', label: 'Large' },
];
const OPACITIES: { value: BarOpacity; label: Phrase }[] = [
  { value: 'subtle', label: 'Subtle' },
  { value: 'medium', label: 'Medium' },
  { value: 'solid', label: 'Solid' },
];

const inWords = <V,>(options: readonly { value: V; label: Phrase }[]) =>
  options.map((o) => ({ value: o.value, label: t(o.label) }));

export function ReactionsSetup() {
  const { emojis: bar, size, opacity } = useStore(reactionSettings);
  const setBar = (emojis: readonly string[]) => {
    setNo('');
    reactionSettings.set({ emojis });
  };
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState('');
  const [no, setNo] = useState(''); // why the last thing didn't happen, in place of the hint
  const [said, setSaid] = useState(''); // read out, for who can't see it move
  const box = useRef<HTMLElement>(null);
  const { drag, press, tap } = useSetupDrag(box, ({ emoji, onBar, at }) => {
    if (at >= 0) {
      setBar(put(bar, emoji, at));
      if (!onBar) setSaid(t('{emoji} added', { emoji }));
    } else if (onBar) remove(emoji);
  });
  const others = drag ? bar.filter((e) => e !== drag.emoji) : bar;
  const shown = !drag ? bar : drag.at < 0 ? others : put(bar, drag.emoji, drag.at);
  const off = Boolean(drag && drag.at < 0);
  useSliding(box, drag?.emoji);

  const remove = (emoji: string) => {
    if (bar.length < 2) return setNo(t('The bar keeps at least one emoji'));
    setBar(without(bar, emoji));
    setPicked(null);
    setSaid(t('{emoji} removed', { emoji }));
  };
  const choose = (emoji: string) => {
    if (bar.includes(emoji)) return setNo(t('{emoji} is on the bar already', { emoji }));
    setBar(swapped(bar, picked, emoji));
    setSaid(picked ? t('{emoji} in place of {picked}', { emoji, picked }) : t('{emoji} added', { emoji }));
    setPicked(null);
  };
  const paste = (text: string) => {
    const emoji = oneEmoji(text);
    if (!emoji) return false;
    choose(emoji);
    setTyped('');
    return true;
  };
  const move = (emoji: string, to: number) => {
    if (to >= 0 && to < bar.length) setBar(put(bar, emoji, to));
  };

  let hint = no || t('Drag to reorder, or drag one off to remove it');
  if (off) hint = drag?.onBar ? t('Let go to remove it') : t('Drop it on the bar');
  else if (picked) hint = t('Tap an emoji below to put it in place of {picked}', { picked });

  return (
    <div className="sang-setup">
      <div className="sang-setup-stage">
        <div className="sang-bar-look" data-size={size} data-opacity={opacity}>
          <span className="sang-bar-cell" aria-hidden="true">
            <GripVertical />
          </span>
          <section ref={box} data-no-pull aria-label={t('Your reactions bar')} className="sang-setup-bar sang-bar-list">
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
                  aria-label={t('{emoji}, place {n} on the bar', { emoji: e, n: i + 1 })}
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
          </section>
        </div>
      </div>
      <p className="sang-setup-hint" role="status">
        {hint}
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>

      <div className="sang-setup-label">{t('Drag or tap one to add it')}</div>
      {/* Sideways it scrolls and upwards it drags, so neither gets in the other's way */}
      <div data-no-pull className="sang-setup-choices">
        {EMOJI_CHOICES.map((e) => {
          const on = bar.includes(e);
          return (
            <button
              key={e}
              type="button"
              aria-label={on ? t('{emoji}, on the bar already', { emoji: e }) : t('Add {emoji}', { emoji: e })}
              aria-disabled={on}
              data-dragged={drag?.emoji === e || undefined}
              onPointerDown={(ev) => {
                if (!on) press(ev, e, -1);
              }}
              onClick={tap(() => {
                choose(e);
              })}
              onContextMenu={(ev) => ev.preventDefault()}
            >
              {e}
            </button>
          );
        })}
      </div>

      <form
        data-brief
        className="sang-setup-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!paste(typed)) setWrong(t('Enter one emoji, and nothing else'));
        }}
      >
        <Field
          label={t('Or type or paste any emoji')}
          className="flex-1"
          autoComplete="off"
          value={typed}
          error={wrong}
          onChange={(e) => {
            setWrong('');
            if (!paste(e.target.value)) setTyped(e.target.value);
          }}
        />
        <Button type="submit">{picked ? t('Swap') : t('Add')}</Button>
      </form>

      <div className="sang-setup-looks">
        <div>
          <div className="sang-setup-label">{t('Bar size')}</div>
          <Segments
            label={t('Bar size')}
            value={size}
            onChange={(v) => reactionSettings.set({ size: v })}
            options={inWords(SIZES)}
          />
        </div>
        <div>
          <div className="sang-setup-label">{t('Bar opacity')}</div>
          <Segments
            label={t('Bar opacity')}
            value={opacity}
            onChange={(v) => reactionSettings.set({ opacity: v })}
            options={inWords(OPACITIES)}
          />
        </div>
      </div>

      {/* What's being dragged, over the finger so it can be seen */}
      {drag && (
        <span
          aria-hidden="true"
          className="sang-setup-dragged"
          data-off={(off && drag.onBar) || undefined}
          style={{ left: drag.x, top: drag.y - (drag.touch ? 34 : 0) }}
        >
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
      const key = el.dataset.onBar ?? '';
      const old = was.current.get(key);
      now.set(key, [el.offsetLeft, el.offsetTop]);
      if (!old || still || key === dragged || (old[0] === el.offsetLeft && old[1] === el.offsetTop)) continue;
      el.animate(
        [{ transform: `translate(${old[0] - el.offsetLeft}px, ${old[1] - el.offsetTop}px)` }, { transform: 'none' }],
        { duration: 160, easing: 'ease-out' },
      );
    }
    was.current = now;
  });
}
