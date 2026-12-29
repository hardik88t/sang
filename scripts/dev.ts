// The whole app on this machine: the Worker (wrangler) and the pages (Vite), stopped together.
// Open http://localhost:5173 and sign in with any name. Data stays in apps/server/.wrangler.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const root = `${import.meta.dirname}/..`;
const server = `${root}/apps/server`;
const web = `${root}/apps/web`;
const port = process.env.WORKER_PORT ?? '8787';

// Wrangler wants the folder of the built pages, though Vite serves them here.
if (!existsSync(`${web}/dist/index.html`)) {
  mkdirSync(`${web}/dist`, { recursive: true });
  writeFileSync(
    `${web}/dist/index.html`,
    '<!doctype html><title>Sang</title>Run pnpm build to see the built app here.',
  );
}
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'sang-beta', '--local'], {
  cwd: server,
  stdio: 'inherit',
  env: { ...process.env, CI: '1' },
});

const running: ChildProcess[] = [];
// The program itself, not npx, which would end and leave it running.
const start = (cwd: string, name: string, args: string[] = []) => {
  const child = spawn(`${cwd}/node_modules/.bin/${name}`, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, WORKER_PORT: port },
  });
  child.on('exit', (code) => stop(code ?? 0));
  running.push(child);
};
const stop = (code: number) => {
  for (const child of running) child.kill();
  process.exit(code);
};
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

start(server, 'wrangler', [
  'dev',
  '--port',
  port,
  '--var',
  'DEV_SIGN_IN:yes',
  '--var',
  'SITE_SECRET:only-for-development',
]);
start(web, 'vite');
