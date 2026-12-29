import type { Page } from '@playwright/test';
import { extendTailwindMerge } from 'tailwind-merge';

// `cx` only joins. Two classes on one element that say the same thing (p-2 and p-4) would leave it to chance which one
// counts, so there may be none. Our text sizes and corners aren't Tailwind's own: they have to be named.
const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'title', 'heading', 'body', 'label', 'small', 'micro'],
      radius: ['chip', 'field', 'film', 'sheet', 'emblem', 'full'],
    },
  },
});
export async function clashes(page: Page): Promise<string[]> {
  const all = await page.evaluate(() => [
    ...new Set([...document.querySelectorAll('[class]')].map((el) => el.getAttribute('class') ?? '')),
  ]);
  return all.flatMap((classes) => {
    const kept = new Set(merge(classes).split(' '));
    const lost = classes.split(/\s+/).filter((name) => name && !kept.has(name));
    return lost.length ? [`${lost.join(' ')} in "${classes}"`] : [];
  });
}
