import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// Looks at every screen on made-up data: pnpm --filter @sang/web looks
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  timeout: 12_000,
  reporter: 'line',
  outputDir: '/tmp/sang-looks',
  use: { baseURL: 'http://localhost:5182', trace: 'off', launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  webServer: {
    command:
      'npx vite build gallery -c gallery/vite.config.ts && npx vite preview gallery -c gallery/vite.config.ts --port 5182 --strictPort',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: 'http://localhost:5182',
    reuseExistingServer: true,
  },
});
