// A newer Sang, as after a deploy: the same app, with other names for its files. The old names are gone.
import fs from 'node:fs';
import path from 'node:path';
import { SANG } from './beta.ts';
import type { Internet } from './internet.ts';

const BUILT = path.join(import.meta.dirname, '..', '..', 'apps', 'web', 'dist');
const NEW = '.new';

/** The server has it from now on. Call what it gives to have the old one back. */
export function deploy(internet: Internet): () => void {
  const names = new Set(fs.readdirSync(path.join(BUILT, 'assets')));
  // What the service worker calls this build.
  const [build] = /\b[0-9a-f]{12}(?=["'`])/.exec(fs.readFileSync(path.join(BUILT, 'sw.js'), 'utf8')) ?? [];
  if (!build) throw new Error('The service worker says no more which build it is of');
  const CODE = /[\w-]+\.(?:js|css)\b/g;
  internet.edit(SANG, {
    path: (asked) =>
      asked.includes(NEW)
        ? asked.replace(NEW, '')
        : asked.replace(CODE, (name) => (names.has(name) ? 'gone.js' : name)),
    text: (answered) =>
      answered
        .replace(CODE, (name) => (names.has(name) ? name.replace(/\.\w+$/, `${NEW}$&`) : name))
        .replaceAll(build, 'abcabcabcabc'),
  });
  return () => internet.edit(SANG);
}
/** Is this page of the newer one? */
export const NEWER = `script[type=module][src*="${NEW}."]`;
