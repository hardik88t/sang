import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { root: import.meta.dirname, include: ['*.browser.ts'], testTimeout: 40_000, maxConcurrency: 4 },
});
