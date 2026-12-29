// Writes wrangler.deploy.jsonc, the configuration that goes live, from wrangler.jsonc and the environment.
// The address and the ids come from there, so they never sit in this public repository.
import { readFileSync, writeFileSync } from 'node:fs';

const folder = `${import.meta.dirname}/..`;

/** Holds the Android app's file and nothing else, so that no clean-up of films ever touches it. */
export const APP_BUCKET = 'sang-beta-app';

export interface Target {
  domain: string;
  databaseId: string;
  version: string;
  /** Is there a bucket with the Android app? */
  app: boolean;
}

interface Config {
  d1_databases: { database_id: string }[];
  vars: Record<string, string>;
  r2_buckets: { binding: string; bucket_name: string }[];
  routes?: { pattern: string; custom_domain: boolean }[];
  [key: string]: unknown;
}

/** The beta lives beside today's Sang: `sang.example.com` gives `sang-beta.example.com`. */
export function betaDomain(live: string): string {
  const rest = live.split('.').slice(1).join('.');
  if (!rest.includes('.')) throw new Error('SANG_WORKER_DOMAIN should look like sang.example.com');
  return `sang-beta.${rest}`;
}

export function configFor(base: Config, { domain, databaseId, version, app }: Target): Config {
  return {
    ...base,
    routes: [{ pattern: domain, custom_domain: true }],
    d1_databases: base.d1_databases.map((database) => ({ ...database, database_id: databaseId })),
    r2_buckets: base.r2_buckets.filter((bucket) => app || bucket.bucket_name !== APP_BUCKET),
    vars: { ...base.vars, VERSION: version },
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
