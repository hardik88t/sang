import { expect, it } from 'vitest';
import { betaDomain, configFor, readBase } from './config.ts';

it('puts the beta beside the live address, never on it', () => {
  expect(betaDomain('sang.example.com')).toBe('sang-beta.example.com');
  expect(() => betaDomain('example.com')).toThrow();
});

const beta = { domain: 'sang-beta.example.com', databaseId: 'id', version: 'v1', releasesFrom: '7 refs/heads/base' };

it('fills in what must not be in the repository, and shares nothing with the live Sang', () => {
  const config = configFor(readBase(), { ...beta, live: null });
  expect(config).toMatchObject({
    name: 'sang-beta',
    routes: [{ pattern: 'sang-beta.example.com', custom_domain: true }],
    d1_databases: [{ binding: 'DB', database_name: 'sang-beta', database_id: 'id' }],
    r2_buckets: [
      { binding: 'FILMS', bucket_name: 'sang-beta-films' },
      { binding: 'APP', bucket_name: 'sang-beta-app' },
    ],
    vars: { VERSION: 'v1', RELEASES_FROM: '7 refs/heads/base' },
  });
  const text = JSON.stringify(config);
  for (const live of ['"sang-films', '"sang"', 'DEV_SIGN_IN']) expect(text).not.toContain(live);
});

it('can ask the live Sang who someone is, and nothing else there', () => {
  const config = configFor(readBase(), { ...beta, live: { domain: 'sang.example.com', worker: 'today' } });
  expect(config).toMatchObject({
    services: [{ binding: 'LIVE', service: 'today' }],
    vars: { LIVE_SITE: 'https://sang.example.com' },
  });
  expect(JSON.stringify(config).split('today')).toHaveLength(2);
});
