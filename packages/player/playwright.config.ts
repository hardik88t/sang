import { defineConfig } from '@playwright/test';

// SANG_CHROMIUM: a browser that's already on this machine, when Playwright's own isn't.
const executablePath = process.env.SANG_CHROMIUM;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  use: { trace: 'off', launchOptions: executablePath ? { executablePath } : {} },
});
