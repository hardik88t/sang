// biome-ignore-all lint: a throwaway
import { createRequire } from 'node:module';
import { test } from '@playwright/test';
const all = createRequire(import.meta.url)('./mock.cjs') as { key: string; html: string }[];
test.use({ viewport: { width: 1500, height: 1085 }, deviceScaleFactor: 1.5, isMobile: false });
for (const { key, html } of all)
  test(key, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1085 }, deviceScaleFactor: 1.5 });
    await page.setContent(html);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `/tmp/pictures/${key}.png` });
  });
