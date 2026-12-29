// Writes wrangler.deploy.jsonc, the configuration that goes live, from wrangler.jsonc and the environment.
// The address and the ids come from there, so they never sit in this public repository.
import { readFileSync, writeFileSync } from 'node:fs';

const folder = `${import.meta.dirname}/..`;

/** Workers KV with the Android app's file. It's in Cloudflare's free part, and no clean-up of films ever touches it. */
export const APP_STORE = 'sang-beta-app';

export interface Target {
  domain: string;
  databaseId: string;
  version: string;
  /** Where the Android app's file is kept; null when there is no such place. */
  app: string | null;
  /** Today's Sang, for the first sign-in of people who have an account there: docs/sign-in.md. */
  live: { domain: string; worker: string } | null;
}

interface Config {
  d1_databases: { database_id: string }[];
  vars: Record<string, string>;
  kv_namespaces: { binding: string; id: string }[];
  routes?: { pattern: string; custom_domain: boolean }[];
  [key: string]: unknown;
}

/** The beta lives beside today's Sang: `sang.example.com` gives `sang-beta.example.com`. */
export function betaDomain(live: string): string {
  const rest = live.split('.').slice(1).join('.');
  if (!rest.includes('.')) throw new Error('SANG_WORKER_DOMAIN should look like sang.example.com');
  return `sang-beta.${rest}`;
}

export function configFor(base: Config, { domain, databaseId, version, live, app }: Target): Config {
  return {
    ...base,
    routes: [{ pattern: domain, custom_domain: true }],
    d1_databases: base.d1_databases.map((database) => ({ ...database, database_id: databaseId })),
    kv_namespaces: app ? base.kv_namespaces.map((store) => ({ ...store, id: app })) : [],
    vars: { ...base.vars, VERSION: version, ...(live ? { LIVE_SITE: `https://${live.domain}` } : {}) },
    ...(live ? { services: [{ binding: 'LIVE', service: live.worker }] } : {}),
  };
}

export function readBase(): Config {
  const text = readFileSync(`${folder}/wrangler.jsonc`, 'utf8').replaceAll(/^\s*\/\/.*$/gm, '');
  return JSON.parse(text) as Config;
}

export function writeConfig(target: Target): string {
  const file = `${folder}/wrangler.deploy.jsonc`;
  writeFileSync(file, `${JSON.stringify(configFor(readBase(), target), null, 2)}\n`);
  return file;
}
