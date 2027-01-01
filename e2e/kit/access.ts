// Can everybody use this page: with a keyboard, a screen reader, a thumb, weak eyes?
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/** Pixels a thumb needs, in both directions. A mouse needs 24, which axe looks at. */
const THUMB = 44;

export interface Problem {
  rule: string;
  where: string;
}

/** Everything wrong with the page as it is now. A page passes with an empty list. */
export async function problemsOn(page: Page): Promise<Problem[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const byHand = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const small = byHand ? await page.evaluate(tooSmall, THUMB) : [];
  return [
    ...violations.flatMap(({ id, nodes }) => nodes.map((node) => ({ rule: id, where: node.target.join(' ') }))),
    ...small.map((where) => ({ rule: `under ${THUMB} px to touch`, where })),
  ];
}

/** Runs in the page: the controls whose touchable area, drawn or not, is smaller than a thumb. */
function tooSmall(thumb: number): string[] {
  const controls = document.querySelectorAll<HTMLElement>(
    'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=slider], [role^=menuitem]',
  );
  const found: string[] = [];
  const was = scrollY;
  for (const control of controls) {
    if (!control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (control.matches(':disabled')) continue;
    // The reactions bar has the size people chose for it.
    if (control.closest('.sang-bar-list')) continue;
    // A link inside a sentence is as small as its words.
    if (control.matches('p a, li p a')) continue;
    control.scrollIntoView({ block: 'center', inline: 'center' });
    const { left, top, width, height } = control.getBoundingClientRect();
    if (width === 0 || height === 0) continue;
    // A press anywhere on a control's label is a press on the control.
    const label = control.closest('label') ?? (control instanceof HTMLInputElement ? control.labels?.[0] : undefined);
    const mine = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (control.contains(hit) || Boolean(label?.contains(hit)));
    };
    const [x, y] = [left + width / 2, top + height / 2];
    // Something lies over it: then this isn't what a finger meets now.
    if (!mine(x, y)) continue;
    /** How far a finger can be off to both sides, in pixels. */
    const reach = (right: number, down: number) => {
      let length = 1;
      for (const way of [-1, 1])
        for (let i = 1; i < thumb && mine(x + way * i * right, y + way * i * down); i++) length++;
      return length;
    };
    // A pixel less, for controls that start at half a pixel.
    if (reach(1, 0) < thumb - 1 || reach(0, 1) < thumb - 1) {
      found.push(
        `${control.tagName.toLowerCase()} "${(control.ariaLabel ?? control.textContent ?? '').trim().slice(0, 40)}" ${Math.round(width)}×${Math.round(height)}`,
      );
    }
  }
  // As it was found: what is looked at next isn't half under the bar at the bottom.
  scrollTo(0, was);
  return found;
}
