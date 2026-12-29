import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { build, type Plugin } from 'vite';
import { contract } from './contract.ts';

const ROOT = path.dirname(import.meta.dirname);
/** Parts larger than this are for films few people have. They're kept on the device once someone needed them. */
const LARGE = 300_000;
/** Of those, what plays streams. A stream can't be kept on a device. */
const FOR_STREAMS = /^assets\/hls-/;
/** What clears the noise from voices. Without a connection there are no calls, so it comes with the first one. */
const FOR_CALLS = /^assets\/rnnoise-/;
/** For servers and robots, not for the app. */
const NOT_NEEDED = new Set(['_headers', 'robots.txt']);

/**
 * Builds the service worker after the app, since it has to know the names of all the app's files: `/sw.js`, which
 * keeps them on the device (src/sw/shell.ts).
 */
export function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const files = Object.values(bundle);
        const entry = files.find((file) => file.type === 'chunk' && file.isEntry);
        const page = bundle['index.html'];
        if (entry?.type !== 'chunk' || page?.type !== 'asset') throw new Error('The app has no page or no main script');
        const first = new Set([entry.fileName, ...entry.imports]);
        const [parts, films]: [string[], string[]] = [[], []];
        for (const file of files) {
          const name = file.fileName;
          if (!name.startsWith('assets/') || name.endsWith('.map') || FOR_CALLS.test(name)) continue;
          const size = file.type === 'chunk' ? file.code.length : file.source.length;
          if (size <= LARGE || first.has(name)) parts.push(name);
          else if (!FOR_STREAMS.test(name)) films.push(name);
        }
        const given = fs
          .readdirSync(path.join(ROOT, 'public'), { recursive: true, withFileTypes: true })
          .filter((file) => file.isFile() && !NOT_NEEDED.has(file.name))
          .map((file) => path.relative(path.join(ROOT, 'public'), path.join(file.parentPath, file.name)));
        const hash = createHash('sha256').update(page.source).update(parts.sort().join());
        for (const file of given.sort()) hash.update(fs.readFileSync(path.join(ROOT, 'public', file)));
        const SHELL = {
          build: hash.digest('hex').slice(0, 12),
          needed: [...parts, ...given].map((file) => `/${file}`),
          films: films.map((file) => `/${file}`),
          main: `/${entry.fileName}`,
        };
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: await compile(SHELL) });
      },
    },
  };
}

async function compile(SHELL: object): Promise<string> {
  const made = await build({
    configFile: false,
    root: ROOT,
    logLevel: 'warn',
    publicDir: false,
    plugins: [contract()],
    resolve: { alias: { '@': path.join(ROOT, 'src') } },
    define: { SHELL: JSON.stringify(SHELL) },
    build: {
      target: 'es2023',
      write: false,
      lib: { entry: path.join(ROOT, 'src/sw/sw.ts'), formats: ['iife'], name: 'sang' },
    },
  });
  const [output] = Array.isArray(made) ? made : [made];
  const files = output && 'output' in output ? output.output : [];
  const [file] = files;
  if (file?.type !== 'chunk' || files.length !== 1) throw new Error('The service worker has to be one file');
  return file.code;
}
