// What flies past and is gone. A busy machine that looks from outside looks too late, so the page writes it down itself.
import type { Locator, Page } from '@playwright/test';

/** An emoji that flew over the film. */
export interface Float {
  emoji: string;
  /** Of its letters, in px. */
  size: number;
  /** How well it's seen at most, from 0 to 1, when that isn't the usual. */
  seen: string;
  /** Milliseconds that each of its moves takes. */
  moves: number[];
}
interface Passed {
  floats: Float[];
  moves: { of: Element; ms: number }[];
}
type Noting = Window & { passed: Passed };

/** To be called before anything flies or moves: the page writes down what does from now on. */
export async function notePassing(page: Page) {
  await note(page);
  return {
    /** What flew, the oldest first. */
    flew: () => page.evaluate(() => (window as unknown as Noting).passed.floats),
    /** How often something was moved by a move of this length. */
    moved: (of: Locator, ms: number) =>
      of.evaluate(
        (el, ms) =>
          (window as unknown as Noting).passed.moves.filter((move) => move.of === el && move.ms === ms).length,
        ms,
      ),
  };
}

const note = (page: Page) =>
  page.evaluate(() => {
    const passed: Passed = { floats: [], moves: [] };
    (window as unknown as Noting).passed = passed;
    const lasts = (move: Animation) => Number(move.effect?.getTiming().duration);
    new MutationObserver((changes) => {
      for (const el of changes.flatMap(({ addedNodes }) => [...addedNodes])) {
        const letters = el instanceof HTMLElement && el.matches('.sang-float') && el.querySelector('.sang-float-emoji');
        if (!letters) continue;
        passed.floats.push({
          emoji: letters.textContent ?? '',
          size: Number.parseFloat(getComputedStyle(letters).fontSize),
          seen: getComputedStyle(el).getPropertyValue('--seen'),
          moves: el.getAnimations().map(lasts),
        });
      }
    }).observe(document.body, { childList: true, subtree: true });
    const { animate } = Element.prototype;
    Element.prototype.animate = function (...how) {
      const move = animate.apply(this, how);
      passed.moves.push({ of: this, ms: lasts(move) });
      return move;
    };
  });
