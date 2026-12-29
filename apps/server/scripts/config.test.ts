import { expect, it } from 'vitest';
import { betaDomain, configFor, readBase } from './config.ts';

it('puts the beta beside the live address, never on it', () => {
  expect(betaDomain('sang.example.com')).toBe('sang-beta.example.com');
  expect(() => betaDomain('example.com')).toThrow();
});

it('fills in what must not be in the repository, and shares nothing with the live Sang', () => {
  const config = configFor(readBase(), { domain: 'sang-beta.example.com', databaseId: 'id', version: 'v1' });
  expect(config).toMatchObject({
    name: 'sang-beta',
    routes: [{ pattern: 'sang-beta.example.com', custom_domain: true }],
    d1_databases: [{ binding: 'DB', database_name: 'sang-beta', database_id: 'id' }],
    vars: { VERSION: 'v1' },
  });
  const text = JSON.stringify(config);
  for (const live of ['sang-films', '"sang"', 'DEV_SIGN_IN']) expect(text).not.toContain(live);
});
