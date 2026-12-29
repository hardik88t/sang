import { defineConfig } from 'vitest/config';

// These run the real ffmpeg on films of a few seconds, so they need it installed, and are not part of `pnpm test`.
export default defineConfig({ test: { testTimeout: 40_000, hookTimeout: 40_000 } });
