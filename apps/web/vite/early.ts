import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const ROOT = path.dirname(import.meta.dirname);
const HEADERS = path.join(ROOT, '../server/src/core/headers.ts');
const TAG = '<script src="/src/app/early.js"></script>';

/**
 * Writes the first script into the page itself. So it's there when no other file is, right after an update, and it's
 * never that of another build. The server allows this one script in a page by its fingerprint, and no other.
 */
export function early(): Plugin {
  return {
    name: 'early',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!html.includes(TAG)) throw new Error(`index.html has no ${TAG}`);
        const script = fs.readFileSync(path.join(ROOT, 'src/app/early.js'), 'utf8').replace(/^ *(\/\/.*)?\n/gm, '');
        const print = `sha256-${createHash('sha256').update(script).digest('base64')}`;
        if (!fs.readFileSync(HEADERS, 'utf8').includes(`'${print}'`))
          throw new Error(`src/app/early.js changed: write '${print}' in apps/server/src/core/headers.ts`);
        return html.replace(TAG, () => `<script>${script}</script>`);
      },
    },
  };
}
