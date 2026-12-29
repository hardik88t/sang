import { expect, it } from 'vitest';
import { betaDomain, configFor, FILM_STORE, readBase } from './config.ts';

it('puts the beta beside the live address, never on it', () => {
  expect(betaDomain('sang.example.com')).toBe('sang-beta.example.com');
  expect(() => betaDomain('example.com')).toThrow();
});

const beta = { domain: 'sang-beta.example.com', databaseId: 'id', version: 'v1', films: FILM_STORE };

it('fills in what must not be in the repository, and shares nothing with the live Sang', () => {
  const config = configFor(readBase(), { ...beta, live: null, app: 'store' });
  expect(config).toMatchObject({
    name: 'sang-beta',
    routes: [{ pattern: 'sang-beta.example.com', custom_domain: true }],
    d1_databases: [{ binding: 'DB', database_name: 'sang-beta', database_id: 'id' }],
    kv_namespaces: [{ binding: 'APP', id: 'store' }],
    r2_buckets: [{ binding: 'FILMS', bucket_name: 'sang-beta-films' }],
    vars: { VERSION: 'v1' },
  });
  const text = JSON.stringify(config);
  for (const live of ['"sang-films', '"sang"', 'DEV_SIGN_IN']) expect(text).not.toContain(live);
});

it('goes live without the Android app, or films of its own, when there is no place for them', () => {
  const config = configFor(readBase(), { ...beta, live: null, app: null, films: null });
  expect([config.kv_namespaces, config.r2_buckets]).toEqual([[], []]);
});

it('can ask the live Sang who someone is, and nothing else there', () => {
  const config = configFor(readBase(), { ...beta, live: { domain: 'sang.example.com', worker: 'today' }, app: null });
  expect(config).toMatchObject({
    services: [{ binding: 'LIVE', service: 'today' }],
    vars: { LIVE_SITE: 'https://sang.example.com' },
  });
  expect(JSON.stringify(config).split('today')).toHaveLength(2);
});
