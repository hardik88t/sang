// What building the Android app and putting it out both need.
import path from 'node:path';
import { betaDomain, SHARED } from './config.ts';

export const ANDROID = path.join(import.meta.dirname, '../../../android');
/** Where the built app waits for the next step. Never in the repository. */
export const OUT = path.join(ANDROID, 'build/release');

export function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

/**
 * The site the app shows and comes from. Both Sangs give out the same app, so phones that still have the one for the
 * beta's address get the one for the main address as an update: docs/switch.md.
 */
export const appDomain = (live: string, shared = SHARED) => (shared ? live : betaDomain(live));

export function appSite(): string {
  const domain = appDomain(need('SANG_WORKER_DOMAIN'));
  if (process.env.GITHUB_ACTIONS) console.info(`::add-mask::${domain}`); // the log is public
  return `https://${domain}`;
}
