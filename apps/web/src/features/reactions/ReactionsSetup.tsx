// Setting up your reactions: one list of all there are, and how the bar looks over a film.
//
// A tap puts one on the bar or takes it off, and it keeps its place. Dragging changes the order, and while one is
// dragged the plus at the end is an X: dropped there, it leaves the list. All of it goes by keys too.

import { emojisIn } from '@sang/moments/emojis';
import { type Phrase, t } from '@sang/words';
import { GripVertical, Plus, X } from 'lucide-react';
import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { Button, Notice, Segments } from '@/ui';
import { put, weave } from './arrange.ts';
import { type BarOpacity, type BarSize, reactionSettings } from './settings.ts';
import { worksHere } from './special.ts';
import { record } from './sync.ts';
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
  const { emojis, list: all, size, opacity } = useStore(reactionSettings);
  // Some can't work in a browser. They aren't shown there, and keep their place in the list.
  const bar = emojis.filter(worksHere);
  const list = all.filter(worksHere);
  const { before } = useStore(record);
  const [no, setNo] = useState(''); // why the last thing didn't happen, in place of the hint
  const [said, setSaid] = useState(''); // read out, for who can't see it move
  const [last, setLast] = useState<string | null>(null); // the one they were at
  const hint = useId();
  const box = useRef<HTMLDivElement>(null);
  const { drag, press, tap } = useSetupDrag(box, ({ emoji, at }) =>
    at === null ? remove(emoji) : save(put(list, emoji, at)),
  );
  const shown = drag && drag.at !== null ? put(list, drag.emoji, drag.at) : list;
  useSliding(box, drag?.emoji);

  /** The bar is what's on, in the order of the list. */
  const save = (shown: readonly string[], on: readonly string[] = bar) => {
    const unseen = (e: string) => !worksHere(e);
    const next = weave(shown, all, unseen);
    setNo('');
    record.set({ before: null });
    reactionSettings.set({
      list: next,
      emojis: next.filter((e) => on.includes(e) || (unseen(e) && emojis.includes(e))),
    });
  };
  const isLast = (emoji: string) => bar.length === 1 && bar[0] === emoji;
  const toggle = (emoji: string) => {
    if (isLast(emoji)) return setNo(t('The bar keeps at least one emoji'));
    save(list, bar.includes(emoji) ? bar.filter((e) => e !== emoji) : [...bar, emoji]);
  };
  const remove = (emoji: string) => {
    if (isLast(emoji)) return setNo(t('The bar keeps at least one emoji'));
    const next = list[list.indexOf(emoji) + 1] ?? list.at(-2);
    save(list.filter((e) => e !== emoji));
    setSaid(t('{emoji} removed', { emoji }));
    // Whoever does this by keys goes on from there.
    if (document.activeElement?.closest('[data-place]'))
      box.current?.querySelector<HTMLElement>(`[data-place="${next}"]`)?.focus();
  };
  const move = (emoji: string, by: 1 | -1) => {
    const to = list.indexOf(emoji) + by;
    if (to < 0 || to >= list.length) return;
    save(put(list, emoji, to));
    setSaid(t('{emoji}, place {n}', { emoji, n: to + 1 }));
  };
  const add = (typed: readonly string[]) => {
    const fresh = [...new Set(typed)].filter((e) => !(list.includes(e) && bar.includes(e)));
    const added = fresh.join(' ');
    if (!added) return setNo(t('{emoji} is in the list already', { emoji: typed.join(' ') }));
    save([...list, ...fresh.filter((e) => !list.includes(e))], [...bar, ...fresh]);
    setNo(t('{emoji} added. Type the next one', { emoji: added }));
    setSaid(t('{emoji} added', { emoji: added }));
  };

  return (
    <div className="sang-setup">
      {before && (
        <Notice
          className="mb-3"
          action={
            <Button small onClick={() => save(before.list, before.emojis)}>
              {t('Use those')}
            </Button>
          }
        >
          {t('These come from your account. This device had other ones until now')}
        </Notice>
      )}
      <section aria-label={t('Your emojis')} aria-describedby={hint}>
        <div ref={box} data-base-ui-swipe-ignore className="sang-setup-list">
          {list.map((e) => {
            const on = bar.includes(e);
            return (
              <button
                key={e}
                type="button"
                data-place={e}
                data-dragged={drag?.emoji === e || undefined}
                style={{ order: shown.indexOf(e) }}
                aria-pressed={on}
                aria-describedby={hint}
                onFocus={() => setLast(e)}
                onPointerDown={(ev) => press(ev, e)}
                onClick={tap(() => toggle(e))}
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
          {drag ? (
            <span data-out={drag.at === null ? 'here' : ''} style={{ order: list.length }} aria-hidden="true">
              <X className="sang-setup-icon" />
            </span>
          ) : (
            <AddEmoji order={list.length} onAdd={add} onWrong={setNo} />
          )}
        </div>
      </section>
      <p role="status" className="sang-setup-under">
        {no || (drag ? t('Drop it on the X to remove it') : t('Tap for on or off. Hold and drag to move'))}
      </p>
      <p id={hint} className="sr-only">
        {t('The arrow keys move an emoji, and Delete takes it out of the list')}
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {/* For who reads the screen by touch, and can neither drag nor press those keys. */}
      {last && list.includes(last) && (
        <div className="sr-only">
          <button type="button" tabIndex={-1} onClick={() => move(last, -1)}>
            {t('Move {emoji} forward', { emoji: last })}
          </button>
          <button type="button" tabIndex={-1} onClick={() => move(last, 1)}>
            {t('Move {emoji} back', { emoji: last })}
          </button>
          <button type="button" tabIndex={-1} onClick={() => remove(last)}>
            {t('Take {emoji} out of the list', { emoji: last })}
          </button>
        </div>
      )}

      <h3 className="sang-setup-label">{t('How it looks over a film')}</h3>
      <div className="sang-setup-stage" aria-hidden="true">
        <div className="sang-bar-look" data-size={size} data-opacity={opacity}>
          <span className="sang-bar-cell">
            <GripVertical />
          </span>
          <div className="sang-bar-list">
            {shown
              .filter((e) => bar.includes(e))
              .map((e) => (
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

/**
 * The plus at the end. It is a box to write in, so a phone brings its keyboard, and that stays until they are done: each
 * emoji typed is added at once. What was typed stays in the box unseen, since clearing it can send a keyboard back from
 * its emojis to its letters.
 */
function AddEmoji({
  order,
  onAdd,
  onWrong,
}: {
  order: number;
  onAdd: (emojis: readonly string[]) => void;
  onWrong: (why: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const had = emojisIn(typed).length;
  const isWrong = typed.trim() !== '' && !typed.trimEnd().endsWith(emojisIn(typed).at(-1) ?? '\0');
  // It moves on with each one that is added before it.
  useEffect(() => {
    if (order && form.current?.contains(document.activeElement)) form.current.scrollIntoView({ block: 'nearest' });
  }, [order]);
  return (
    <form
      ref={form}
      data-brief
      className="sang-setup-add"
      style={{ order }}
      onSubmit={(e) => {
        e.preventDefault();
        e.currentTarget.querySelector('input')?.blur();
      }}
    >
      <input
        aria-label={t('Add emojis: type or paste them')}
        title={t('Add emojis: type or paste them')}
        autoComplete="off"
        enterKeyHint="done"
        data-wrong={isWrong || undefined}
        value={typed}
        onFocus={() => onWrong(t('Type or paste emojis'))}
        onBlur={() => {
          setTyped('');
          onWrong('');
        }}
        onChange={({ target: { value } }) => {
          setTyped(value);
          const fresh = emojisIn(value).slice(had);
          if (fresh.length) onAdd(fresh);
          else if (value.length > typed.length) onWrong(t('Only emojis go in the list'));
        }}
      />
      {!isWrong && <Plus className="sang-setup-icon" aria-hidden />}
    </form>
  );
}

/** The ones that make room slide to their new places. (offsetLeft ignores the slide itself.) */
function useSliding(box: RefObject<HTMLElement | null>, dragged: string | undefined) {
  const was = useRef(new Map<string, [number, number]>());
  useLayoutEffect(() => {
    const now = new Map<string, [number, number]>();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const el of box.current?.querySelectorAll<HTMLElement>('[data-place]') ?? []) {
      const key = el.dataset.place ?? '';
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
