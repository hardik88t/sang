import path from 'node:path';
import type { Plugin } from 'vite';

const ROUTES = path.resolve(import.meta.dirname, '../../../packages/protocol/src/http');

const isCheck = (value: unknown) => typeof value === 'object' && value !== null && '_zod' in value;
const isPlain = (value: unknown) =>
  typeof value !== 'object' ||
  value === null ||
  Array.isArray(value) ||
  Object.getPrototypeOf(value) === Object.prototype;

/**
 * The routes without their checks. Only the server checks what comes in, so the page's scripts leave out what describes
 * it, and with that the whole library that does it. Where there is a check they know just that. A page that asks for
 * one by its name doesn't build. What's said in a room keeps its checks: watching alone, the page is the room.
 */
export function contract(): Plugin {
  return {
    name: 'contract',
    apply: 'build',
    async load(id) {
      if (path.dirname(id) !== ROUTES || path.basename(id) === 'index.ts') return null;
      const all = Object.entries((await import(id)) as Record<string, unknown>);
      // One with something to run in it stays as it is written.
      if (!all.length || all.some(([, value]) => typeof value === 'function')) return null;
      const code = all
        .filter(([, value]) => !isCheck(value))
        .map(([name, value]) => {
          const data = JSON.stringify(value, (inside, one) => {
            if (isCheck(one)) return true;
            if (!isPlain(one)) throw new Error(`${name}.${inside} in ${id} can’t be written as data`);
            return one;
          });
          return `export const ${name} = ${data};`;
        });
      return { code: code.join('\n'), map: { mappings: '' } };
    },
  };
}
