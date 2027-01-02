import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { contract } from './vite/contract.ts';
import { early } from './vite/early.ts';
import { firstLoad } from './vite/firstLoad.ts';
import { oldPhones } from './vite/oldPhones.ts';
import { serviceWorker } from './vite/serviceWorker.ts';

// The Worker runs beside Vite in development (scripts/dev.ts). It sees the page's own address, so the
// origin check behaves as it does live.
const worker = `http://127.0.0.1:${process.env.WORKER_PORT ?? 8787}`;

export default defineConfig({
  // The service worker names every file, so it comes after those that make one. Then all of it is looked at.
  plugins: [react(), tailwindcss(), contract(), early(), firstLoad(), serviceWorker(), oldPhones()],
  worker: { plugins: () => [contract()] },
  resolve: { alias: { '@': `${import.meta.dirname}/src` } },
  build: {
    target: 'es2023',
    sourcemap: true,
    // Everything here is ours or cached for good: many small files load no slower, and a page asks only for its own.
    chunkSizeWarningLimit: 300,
    // Every browser of that target can do it by itself.
    modulePreload: { polyfill: false },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: Object.fromEntries(
      ['/api', '/ws', '/app', '/media', '/version.json'].map((path) => [path, { target: worker, ws: path === '/ws' }]),
    ),
  },
});
