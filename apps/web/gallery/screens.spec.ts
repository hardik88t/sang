import { createRequire } from 'node:module';
import { expect, type Page, test } from '@playwright/test';
import { clashes } from './clashes.ts';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const SCREENS = [
  '/',
  '/rooms',
  '/rooms/friday',
  '/library',
  '/library?tab=videos',
  '/library?tab=history',
  '/library?tab=shared',
  '/playlist/fri',
  '/playlist/slow',
  '/video/lantern',
  '/you',
  '/you/downloads',
  '/you/settings',
  '/you/account',
  '/admin',
  '/admin?key=wrong',
  '/admin?key=spent',
  '/admin/storage',
  '/admin/log',
  '/signin',
  '/invite/room',
  '/invite/plain',
  '/invite/used',
  '/nowhere',
  '/r/friday?paused=1&notice=wait',
  '/r/friday?film=none',
  '/r/friday?solo&paused',
  '/r/friday?ended=full',
  '/library?mini=1',
];
const WITH_STATES = ['/', '/rooms', '/library', '/playlist/fri', '/you/downloads', '/admin'];
const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const LAPTOP = { viewport: { width: 1366, height: 768 } };

const at = (path: string, more: Record<string, string>) => {
  const u = new URL(path, 'http://x');
  for (const [k, v] of Object.entries(more)) u.searchParams.set(k, v);
  return u.pathname + u.search;
};
async function open(page: Page, path: string) {
  const wrong: string[] = [];
  page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()));
  page.on('pageerror', (e) => wrong.push(e.message));
  await page.goto(path);
  await page.locator('h1').first().waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  return wrong;
}
async function axe(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    interface Found {
      id: string;
      nodes: { target: string[]; any: { message: string }[] }[];
    }
    const { axe } = window as unknown as { axe: { run(on: Document, how: object): Promise<{ violations: Found[] }> } };
    const kinds = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
    const { violations } = await axe.run(document, { runOnly: kinds });
    return violations.flatMap((v) =>
      v.nodes.slice(0, 3).map((n) => `${v.id}: ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`),
    );
  });
}
/** What a finger can hit: the thing itself, or the wider area its ::after gives it. */
const small = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>('a,button,input,select,label:has(input),[role=switch],[role=radio]'),
    ].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('.sr-only,[aria-hidden=true]') || el.className.includes?.('sr-only') || r.bottom < 0)
        return [];
      const row = el.closest('label');
      const box = row && row !== el ? row.getBoundingClientRect() : r;
      const a = getComputedStyle(el, '::after');
      const w = Math.max(box.width, a.position === 'absolute' ? parseFloat(a.width) || 0 : 0);
      const h = Math.max(box.height, a.position === 'absolute' ? parseFloat(a.height) || 0 : 0);
      return w >= 43.5 && h >= 43.5
        ? []
        : [
            `${el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').slice(0, 30)}" ${Math.round(w)}x${Math.round(h)}`,
          ];
    }),
  );

for (const [name, use] of [
  ['phone', PHONE],
  ['laptop', LAPTOP],
] as const) {
  test.describe(name, () => {
    test.use(use);
    for (const path of SCREENS) {
      test(`${path} is whole`, async ({ page }) => {
        const wrong = await open(page, path);
        expect(await clashes(page), 'no class against another').toEqual([]);
        expect(await page.locator('h1').count(), 'one h1').toBe(1);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          'no sideways scroll',
        ).toBeLessThanOrEqual(0);
        if (path !== '/') expect(await page.title()).toMatch(/.+ · Sang$/);
        if (name === 'phone') expect(await small(page), 'nothing smaller than a finger').toEqual([]);
        expect(await axe(page), 'dark').toEqual([]);
        await page.evaluate(() => {
          document.documentElement.dataset.theme = 'light';
        });
        await page.waitForTimeout(200);
        expect(await axe(page), 'light').toEqual([]);
        expect(wrong).toEqual([]);
      });
    }
  });
}

test.describe('states', () => {
  test.use(PHONE);
  for (const path of WITH_STATES) {
    for (const state of ['loading', 'empty', 'failed', 'offline']) {
      test(`${path} ${state}`, async ({ page }) => {
        const wrong = await open(page, at(path, { state }));
        expect(await clashes(page), 'no class against another').toEqual([]);
        expect(await axe(page)).toEqual([]);
        if (state === 'failed') await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
        expect(wrong).toEqual([]);
      });
    }
  }
});
