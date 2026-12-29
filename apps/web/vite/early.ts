import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const EARLY = '/early.js';

/**
 * The script index.html starts with gets a name that says what's in it, as all others have. A page that comes from the
 * server may be newer than what the device keeps, and must never run another build's.
 */
export function early(): Plugin {
  let address = EARLY;
  return {
    name: 'early',
    apply: 'build',
    generateBundle() {
      const source = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', EARLY));
      const file = this.emitFile({ type: 'asset', name: 'early.js', source });
      address = `/${this.getFileName(file)}`;
    },
    transformIndexHtml: (html) => html.replace(`"${EARLY}"`, `"${address}"`),
  };
}
