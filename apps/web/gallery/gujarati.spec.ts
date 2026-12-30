import { expect, type Page, test } from '@playwright/test';
import { page as words } from '../../../packages/words/src/gu/index.ts';
import { SCREENS } from './addresses.ts';
import { asWideAsTheWindow, sticksOut } from './fits.ts';

// Every page in Gujarati: no text of ours is left in English, and longer words push nothing out of the window.
const SIZES = [
  { width: 360, height: 740 },
  { width: 320, height: 568 },
  { width: 1366, height: 768 },
];

const bare = (text: string) => text.replace(/\{\w+\}/g, '');

/**
 * The English texts as they'd stand on a page, holes filled. A text that is the same in both languages is a name, and
 * one that is little more than its holes would find itself in the name of a film.
 */
const ENGLISH = Object.entries(words)
  .filter(([english, gujarati]) => english !== gujarati && (!english.includes('{') || /[a-z]{5}/i.test(bare(english))))
  .map(([english]) =>
    english
      .split(/\{\w+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.+'),
  );
const isEnglish = new RegExp(`^(?:${ENGLISH.join('|')})$`, 's');

/** What people read on the page, or hear of it. */
const said = (page: Page) =>
  page.evaluate(() => {
    const texts = new Set<string>();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode())
      if (!walk.currentNode.parentElement?.closest('script,style')) texts.add(walk.currentNode.nodeValue ?? '');
    for (const el of document.querySelectorAll('[aria-label],[title],[placeholder],[alt],[aria-valuetext]'))
      for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'aria-valuetext'])
        texts.add(el.getAttribute(name) ?? '');
    return [document.title, ...texts].map((text) => text.trim()).filter(Boolean);
  });

for (const path of SCREENS) {
  test(`${path} speaks Gujarati`, async ({ page }) => {
    await page.goto(`${path}${path.includes('?') ? '&' : '?'}lang=gu`);
    await page.locator('h1').first().waitFor({ state: 'attached' });
    await page.evaluate(() => document.fonts.ready);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      expect((await said(page)).filter((text) => isEnglish.test(text))).toEqual([]);
      await expect.poll(() => sticksOut(page), `${size.width} px`).toEqual([]);
      expect(await asWideAsTheWindow(page), `${size.width} px`).toBe(true);
    }
  });
}
