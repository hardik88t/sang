import type { Page } from '@playwright/test';

/** What sticks out of the window to a side, though nothing scrolls it. A phone then lays the whole page out as wide as
    that: it opens zoomed in, with the bar at the bottom out of sight. `scrollWidth - innerWidth` doesn't tell, because
    on a phone the inner width grows with the page. */
export const sticksOut = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const wide = document.documentElement.clientWidth;
    const held = (el: Element): boolean => {
      // `#app` cuts off what is too wide, so that no page is ever broken by it. That doesn't make it right.
      for (let up = el.parentElement; up && up.id !== 'app' && up !== document.body; up = up.parentElement) {
        if (getComputedStyle(up).overflowX !== 'visible') return true;
      }
      return false;
    };
    const out = [...document.body.querySelectorAll('*')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && (r.right > wide + 0.5 || r.left < -0.5) && !held(el);
    });
    // The innermost ones: those around them are only as wide as they are.
    return out
      .filter((el) => !out.some((other) => other !== el && el.contains(other)))
      .map((el) => `${el.tagName} "${(el.textContent ?? '').slice(0, 40)}" ${el.getAttribute('class') ?? ''}`);
  });

/** The page is as wide as the window, and the bar lies along its lower edge. */
export const asWideAsTheWindow = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const { clientWidth, scrollWidth } = document.documentElement;
    const bar = [...document.querySelectorAll('nav')].find((el) => getComputedStyle(el).position === 'fixed');
    const seen = visualViewport as VisualViewport;
    return (
      scrollWidth <= clientWidth &&
      innerWidth === clientWidth &&
      (!bar?.offsetHeight || Math.abs(bar.getBoundingClientRect().bottom - seen.height) < 1)
    );
  });

/** What can be pressed or read, but lies under a camera cutout of this width, on either side. A row that is pushed
    sideways may: it only passes by there. */
export const underTheCutout = (page: Page, cut: number): Promise<string[]> =>
  page.evaluate((size) => {
    const pushed = (el: Element): boolean => {
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (up.scrollWidth > up.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(up).overflowX)) return true;
      }
      return false;
    };
    return [...document.querySelectorAll('a, button:not([aria-hidden]), input, select, h1, h2, h3, p, output')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const seen = r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight;
        return seen && (r.left < size - 0.5 || r.right > innerWidth - size + 0.5) && !pushed(el);
      })
      .map((el) => `${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').slice(0, 40)}"`);
  }, cut);
