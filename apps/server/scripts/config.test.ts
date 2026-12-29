import { expect, it } from 'vitest';
import { betaDomain, configFor, readBase } from './config.ts';

it('puts the beta beside the live address, never on it', () => {
  expect(betaDomain('sang.example.com')).toBe('sang-beta.example.com');
  expect(() => betaDomain('example.com')).toThrow();
});

it('fills in what must not be in the repository, and shares nothing with the live Sang', () => {
  const config = configFor(readBase(), { domain: 'sang-beta.example.com', databaseId: 'id', version: 'v1', app: true });
  expect(config).toMatchObject({
    name: 'sang-beta',
    routes: [{ pattern: 'sang-beta.example.com', custom_domain: true }],
    d1_databases: [{ binding: 'DB', database_name: 'sang-beta', database_id: 'id' }],
    r2_buckets: [{ binding: 'APP', bucket_name: 'sang-beta-app' }],
    vars: { VERSION: 'v1' },
  });
  const text = JSON.stringify(config);
  for (const live of ['sang-films', '"sang"', 'DEV_SIGN_IN']) expect(text).not.toContain(live);
});

it('goes live without the Android app when there is no place for it', () => {
  const target = { domain: 'sang-beta.example.com', databaseId: 'id', version: 'v1', app: false };
  expect(configFor(readBase(), target).r2_buckets).toEqual([]);
});
