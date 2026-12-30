// Writes wrangler.deploy.jsonc, the configuration that goes live, from wrangler.jsonc and the environment.
// The address and the ids come from there, so they never sit in this public repository.
import { readFileSync, writeFileSync } from 'node:fs';

const folder = `${import.meta.dirname}/..`;

/** Two Sangs run from this repository. Today's, from `main`, is a third Worker: `sang`. */
export type Which = 'beta' | 'stable';
export const WORKER: Record<Which, string> = { beta: 'sang-beta', stable: 'sang-stable' };
/** Made for the beta, and later everybody's. It keeps its name, since a database can't get another one. */
export const DATABASE = 'sang-beta';
/** Today's Sang keeps its films there. They stay where they are. */
const FILMS = 'sang-films';

/**
 * The switch, docs/switch.md. False: the beta stands apart, with a bucket and a timer of its own, and stable can be put
 * up but does nothing. True: both have one database and one bucket, and only stable has the timer and works on films.
 */
export const SHARED = false;

export interface Target {
  which: Which;
  shared: boolean;
  /** Null as long as another Worker has its address: putting it live never takes that away. */
  domain: string | null;
  databaseId: string;
  version: string;
  /** The repository's number and the branch: only its release job may bring a new version of the Android app. */
  releasesFrom: string;
  /** The converter's image; null when there is none. */
  converter: string | null;
  /** Today's Sang, for the first sign-in of people who have an account there: docs/sign-in.md. */
  live: { domain: string; worker: string } | null;
}

interface Config {
  d1_databases: { database_id: string }[];
  vars: Record<string, string>;
  r2_buckets: { binding: string; bucket_name: string }[];
  durable_objects: { bindings: { name: string; class_name: string; script_name?: string }[] };
  triggers: { crons: string[] };
  routes?: { pattern: string; custom_domain: boolean }[];
  [key: string]: unknown;
}

/** The beta lives beside today's Sang: `sang.example.com` gives `sang-beta.example.com`. */
export function betaDomain(live: string): string {
  const rest = live.split('.').slice(1).join('.');
  if (!rest.includes('.')) throw new Error('SANG_WORKER_DOMAIN should look like sang.example.com');
  return `sang-beta.${rest}`;
}

export function configFor(base: Config, target: Target): Config {
  const { which, shared, domain, databaseId, version, live, releasesFrom, converter } = target;
  // Two timers would each take the other's jobs for lost, and two that make films would each count hours of their own.
  const works = shared === (which === 'stable');
  const makesFilms = which === 'stable' || !shared;
  const { bindings } = base.durable_objects;
  return {
    ...base,
    name: WORKER[which],
    ...(domain ? { routes: [{ pattern: domain, custom_domain: true }] } : {}),
    d1_databases: base.d1_databases.map((database) => ({ ...database, database_id: databaseId })),
    r2_buckets: base.r2_buckets.map((bucket) =>
      bucket.binding === 'FILMS' && (shared || which === 'stable') ? { ...bucket, bucket_name: FILMS } : bucket,
    ),
    triggers: works ? base.triggers : { crons: [] },
    durable_objects: {
      bindings: makesFilms
        ? bindings
        : bindings.map((one) => (one.name === 'JOBS' ? { ...one, script_name: WORKER.stable } : one)),
    },
    ...(converter && makesFilms ? { containers: [containerOf(converter)] } : {}),
    vars: {
      ...base.vars,
      VERSION: version,
      RELEASES_FROM: releasesFrom,
      ...(live ? { LIVE_SITE: `https://${live.domain}` } : {}),
      ...(converter || !makesFilms ? { CONVERTER: 'yes' } : {}),
      // Only in a bucket that nobody else has films in: kept/clean.ts.
      ...(which === 'beta' && !shared ? { SWEEPS: 'yes' } : {}),
    },
    ...(live ? { services: [{ binding: 'LIVE', service: live.worker }] } : {}),
  };
}

/** Runs beside each film job, which says itself how big: src/kept/converter.ts. */
const containerOf = (image: string) => ({
  class_name: 'FilmJob',
  scheduling_policy: 'durable_object',
  images: { converter: { image } },
  observability: { logs: { enabled: true } },
});

export function readBase(): Config {
  const text = readFileSync(`${folder}/wrangler.jsonc`, 'utf8').replaceAll(/^\s*\/\/.*$/gm, '');
  return JSON.parse(text) as Config;
}

export function writeConfig(target: Target): string {
  const file = `${folder}/wrangler.deploy.jsonc`;
  writeFileSync(file, `${JSON.stringify(configFor(readBase(), target), null, 2)}\n`);
  return file;
}
