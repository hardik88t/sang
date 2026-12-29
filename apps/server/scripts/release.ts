// What building the Android app and putting it out both need.
import path from 'node:path';
import { betaDomain } from './config.ts';

export const ANDROID = path.join(import.meta.dirname, '../../../android');
/** Where the built app waits for the next step. Never in the repository. */
export const OUT = path.join(ANDROID, 'build/release');

export function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

export function betaSite(): string {
  const domain = betaDomain(need('SANG_WORKER_DOMAIN'));
  if (process.env.GITHUB_ACTIONS) console.info(`::add-mask::${domain}`); // the log is public
  return `https://${domain}`;
}
