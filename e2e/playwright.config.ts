import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { certificate } from './kit/certificate.ts';

// GitHub's machines have Chrome, which plays the usual films; so does the browser of a cloud machine.
const installed = '/opt/pw-browsers/chromium';
const browser = fs.existsSync(installed) ? { executablePath: installed } : { channel: 'chrome' };

export default defineConfig({
  testDir: './specs',
  outputDir: '../test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // A second try only on GitHub, to write down what happens. A test that needed it fails the checks all the same.
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: true,
  // They wait more than they work: three side by side are no slower each on four processors.
  workers: 3,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]]
    : 'list',
  use: {
    // Writing one down costs a third of the time, so only when something went wrong before.
    trace: 'on-first-retry',
    permissions: ['camera', 'microphone'],
    launchOptions: {
      ...browser,
      args: [
        `--ignore-certificate-errors-spki-list=${certificate().fingerprint}`,
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
  },
  projects: [
    { name: 'laptop', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
  ],
});
