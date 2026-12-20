// Browser libraries Sang serves from node_modules at /vendor/: hls.js, and
// mediabunny with its sound add-ons (for remuxing a Drive MKV on the device,
// see public/prepare.js). The add-ons import "mediabunny" by name, which a
// browser can't resolve, so that import is pointed at our copy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'node_modules');
const at = (rel) => path.join(MODULES, rel);
export const VENDOR = {
  'hls.min.js': () => at('hls.js/dist/hls.min.js'),
  'mediabunny/mediabunny.mjs': () => at('mediabunny/dist/bundles/mediabunny.min.mjs'),
  'mediabunny/ac3.mjs': () => at('@mediabunny/ac3/dist/bundles/mediabunny-ac3.min.mjs'),
  'mediabunny/dts.mjs': () => at('@mediabunny/dts/dist/bundles/mediabunny-dts.min.mjs'),
  'mediabunny/aac-encoder.mjs': () => at('@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.mjs'),
};
// The file's text as served (only the .mjs files are changed).
export function vendorFile(name) {
  const file = VENDOR[name]?.();
  if (!file) return null;
  const body = fs.readFileSync(file);
  if (!name.endsWith('.mjs')) return body;
  return Buffer.from(body.toString('utf8').replace(/from\s*["']mediabunny["']/g, 'from"./mediabunny.mjs"'));
}
