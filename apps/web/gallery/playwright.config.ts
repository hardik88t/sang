import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// GitHub's machines have Chrome; a cloud machine has this one.
const installed = '/opt/pw-browsers/chromium';

// Looks at every screen on made-up data: pnpm --filter @sang/web looks
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  timeout: 12_000,
  reporter: process.env.CI ? [['github'], ['line']] : 'line',
  workers: process.env.CI ? 4 : undefined,
  outputDir: '/tmp/sang-looks',
  use: {
    baseURL: 'http://localhost:5182',
    trace: 'off',
    launchOptions: fs.existsSync(installed) ? { executablePath: installed } : { channel: 'chrome' },
  },
  webServer: {
    command:
      'npx vite build gallery -c gallery/vite.config.ts && npx vite preview gallery -c gallery/vite.config.ts --port 5182 --strictPort',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: 'http://localhost:5182',
    reuseExistingServer: true,
  },
});
