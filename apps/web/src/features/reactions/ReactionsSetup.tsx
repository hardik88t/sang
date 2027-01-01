// Setting up your reactions, one question after the other: in which order they stand, which ones
// there are, and how the bar looks over a film.
//
// The order is changed by dragging, or by tapping one and then the arrows. Which ones: a tap puts
// one on the bar or takes it off, and everything stays where it is meanwhile.

import { EMOJI_CHOICES, oneEmoji } from '@sang/moments/emojis';
import { type Phrase, t } from '@sang/words';
import { ArrowLeft, ArrowRight, Check, GripVertical } from 'lucide-react';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { Button, Field, IconButton, Segments } from '@/ui';
import { put, without } from './arrange.ts';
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
  const [picked, setPicked] = useState<string | null>(null);
  const [no, setNo] = useState(''); // why the last thing didn't happen, in place of the hint
  const [said, setSaid] = useState(''); // read out, for who can't see it move
  // Theirs, from the keyboard: they stay to choose from after being taken off.
  const [own, setOwn] = useState(() => bar.filter((e) => !EMOJI_CHOICES.includes(e)));
  const box = useRef<HTMLElement>(null);
  const { drag, press, tap } = useSetupDrag(box, ({ emoji, at }) => setBar(put(bar, emoji, at)));
  const shown = drag ? put(bar, drag.emoji, drag.at) : bar;
  useSliding(box, drag?.emoji);

  const setBar = (emojis: readonly string[]) => {
    setNo('');
    reactionSettings.set({ emojis });
  };
  const remove = (emoji: string) => {
    if (bar.length < 2) return setNo(t('The bar keeps at least one emoji'));
    setBar(without(bar, emoji));
    setPicked(null);
    setSaid(t('{emoji} removed', { emoji }));
  };
  const add = (emoji: string) => {
    if (bar.includes(emoji)) return setNo(t('{emoji} is on the bar already', { emoji }));
    setBar([...bar, emoji]);
    setSaid(t('{emoji} added', { emoji }));
  };
  const move = (emoji: string, by: 1 | -1) => {
    const to = bar.indexOf(emoji) + by;
    if (to < 0 || to >= bar.length) return;
    setBar(put(bar, emoji, to));
    setSaid(t('{emoji}, place {n} on the bar', { emoji, n: to + 1 }));
  };
  const place = picked ? bar.indexOf(picked) : -1;

  return (
    <div className="sang-setup">
      <h3 className="sang-setup-label">{t('The order on your bar')}</h3>
      <section ref={box} data-no-pull aria-label={t('Your reactions bar')} className="sang-setup-order">
        {bar.map((e) => {
          const i = shown.indexOf(e);
          return (
            <button
              key={e}
              type="button"
              data-on-bar={e}
              data-dragged={drag?.emoji === e || undefined}
              style={{ order: i }}
              aria-label={t('{emoji}, place {n} on the bar', { emoji: e, n: i + 1 })}
              aria-pressed={picked === e}
              onPointerDown={(ev) => press(ev, e)}
              onClick={tap(() => setPicked(picked === e ? null : e))}
              onContextMenu={(ev) => ev.preventDefault()}
              onKeyDown={(ev) => {
                if (ev.key === 'Delete' || ev.key === 'Backspace') remove(e);
                else if (ev.key === 'ArrowLeft') move(e, -1);
                else if (ev.key === 'ArrowRight') move(e, 1);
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
      {/* One height for both, so that nothing under it jumps. */}
      <div className="sang-setup-under">
        {picked && place >= 0 && !drag && !no ? (
          <>
            <IconButton
              label={t('Move {emoji} forward', { emoji: picked })}
              icon={ArrowLeft}
              disabled={place === 0}
              onClick={() => move(picked, -1)}
            />
            <IconButton
              label={t('Move {emoji} back', { emoji: picked })}
              icon={ArrowRight}
              disabled={place === bar.length - 1}
              onClick={() => move(picked, 1)}
            />
            <Button look="quiet" onClick={() => remove(picked)}>
              {t('Take {emoji} off', { emoji: picked })}
            </Button>
          </>
        ) : (
          <p role="status">{no || t('Drag to change the order, or tap one')}</p>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>

      <h3 className="sang-setup-label">{t('Which ones are on it')}</h3>
      <fieldset className="sang-setup-choices">
        <legend className="sr-only">{t('Which ones are on it')}</legend>
        {[...own, ...EMOJI_CHOICES].map((e) => {
          const on = bar.includes(e);
          return (
            <button key={e} type="button" aria-pressed={on} onClick={() => (on ? remove(e) : add(e))}>
              {e}
              {on && <Check className="sang-setup-tick" aria-hidden />}
            </button>
          );
        })}
      </fieldset>
      <AnyEmoji
        onAdd={(emoji) => {
          if (!own.includes(emoji) && !EMOJI_CHOICES.includes(emoji)) setOwn([emoji, ...own]);
          add(emoji);
        }}
      />

      <h3 className="sang-setup-label">{t('How it looks over a film')}</h3>
      <div className="sang-setup-stage" aria-hidden="true">
        <div className="sang-bar-look" data-size={size} data-opacity={opacity}>
          <span className="sang-bar-cell">
            <GripVertical />
          </span>
          <div className="sang-bar-list">
            {shown.map((e) => (
              <span key={e} className="sang-bar-cell">
                {e}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="sang-setup-looks">
        <div>
          <div className="sang-setup-name">{t('Bar size')}</div>
          <Segments
            label={t('Bar size')}
            value={size}
            onChange={(v) => reactionSettings.set({ size: v })}
            options={inWords(SIZES)}
          />
        </div>
        <div>
          <div className="sang-setup-name">{t('Bar opacity')}</div>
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
          style={{ left: drag.x, top: drag.y - (drag.touch ? 34 : 0) }}
        >
          {drag.emoji}
        </span>
      )}
    </div>
  );
}

/** One that isn't among them, from the keyboard. It's added as soon as it is one. */
function AnyEmoji({ onAdd }: { onAdd: (emoji: string) => void }) {
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState('');
  const paste = (text: string) => {
    const emoji = oneEmoji(text);
    if (!emoji) return false;
    onAdd(emoji);
    setTyped('');
    return true;
  };
  return (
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
      <Button type="submit">{t('Add')}</Button>
    </form>
  );
}

/** The ones that make room slide to their new places. (offsetLeft ignores the slide itself.) */
function useSliding(box: RefObject<HTMLElement | null>, dragged: string | undefined) {
  const was = useRef(new Map<string, [number, number]>());
  useLayoutEffect(() => {
    const now = new Map<string, [number, number]>();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const el of box.current?.querySelectorAll<HTMLElement>('[data-on-bar]') ?? []) {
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
