import { defineConfig } from 'vitest/config';

// Everything that runs in plain Node. The Worker's tests run inside the Workers
// runtime and have their own config (apps/server/vitest.config.ts).
export default defineConfig({
  test: {
    include: [
      'packages/*/{src,test}/**/*.test.{ts,tsx}',
      'apps/web/{src,test}/**/*.test.{ts,tsx}',
      'scripts/**/*.test.ts',
      'apps/server/scripts/*.test.ts',
    ],
  },
});
