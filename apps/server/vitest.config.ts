import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// These tests run inside the Workers runtime, with a real D1, real Durable Objects and no network.
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          DEV_SIGN_IN: 'yes',
          SITE_SECRET: 'only for tests',
          DRIVE_KEY: 'a key',
          SWEEPS: 'yes',
          SETUP_CODE: 'the setup code',
          RELEASES_FROM: '7 refs/heads/base',
          TEST_MIGRATIONS: await readD1Migrations(`${import.meta.dirname}/migrations`),
        },
        // One file of tests makes more changes a minute than a person does.
        ratelimits: Object.fromEntries(
          ['SIGN_IN', 'DOOR', 'WRITE', 'LOOKUP', 'RELAY'].map((name, i) => [
            `LIMIT_${name}`,
            { namespace_id: `${i + 1}`, simple: { limit: 100_000, period: 60 as const } },
          ]),
        ),
      },
    })),
  ],
  test: { include: ['test/**/*.test.ts', 'src/**/*.test.ts'], setupFiles: ['test/setup.ts'] },
});
