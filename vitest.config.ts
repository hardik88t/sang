import { defineConfig } from 'vitest/config';

// Everything that runs in plain Node. The Worker's tests run inside the Workers
// runtime and have their own config (apps/server/vitest.config.ts).
export default defineConfig({
  // The web app's own name for its files.
  resolve: { alias: { '@/': new URL('./apps/web/src/', import.meta.url).pathname } },
  test: {
    // The colour test reads the real tokens; without this every stylesheet comes out empty.
    css: { include: [/tokens\.css/] },
    include: [
      'packages/*/{src,test}/**/*.test.{ts,tsx}',
      'apps/web/{src,test}/**/*.test.{ts,tsx}',
      'apps/server/scripts/*.test.ts',
      'tools/**/*.test.ts',
      'e2e/**/*.test.ts',
    ],
  },
});
