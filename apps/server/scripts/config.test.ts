import { describe, expect, it } from 'vitest';
import { betaDomain, configFor, readBase, type Which } from './config.ts';

it('puts the beta beside the live address, never on it', () => {
  expect(betaDomain('sang.example.com')).toBe('sang-beta.example.com');
  expect(() => betaDomain('example.com')).toThrow();
});

const beta = {
  which: 'beta' as const,
  shared: false,
  domain: 'sang-beta.example.com',
  databaseId: 'id',
  version: 'v1',
  releasesFrom: '7 refs/heads/base',
  converter: null,
};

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
    vars: { VERSION: 'v1', RELEASES_FROM: '7 refs/heads/base', SWEEPS: 'yes' },
    triggers: { crons: ['*/10 * * * *'] },
    durable_objects: readBase().durable_objects,
  });
  const text = JSON.stringify(config);
  for (const live of ['"sang-films', '"sang"', 'DEV_SIGN_IN']) expect(text).not.toContain(live);
});

it('runs the converter beside each film job, when there is one', () => {
  const of = (converter: string | null) => configFor(readBase(), { ...beta, live: null, converter });
  expect(of('image@sha256:1')).toMatchObject({
    containers: [
      {
        class_name: 'FilmJob',
        scheduling_policy: 'durable_object',
        images: { converter: { image: 'image@sha256:1' } },
      },
    ],
    vars: { CONVERTER: 'yes' },
  });
  expect(of(null)).not.toHaveProperty('containers');
  expect(of(null).vars).not.toHaveProperty('CONVERTER');
});

it('can ask the live Sang who someone is, and nothing else there', () => {
  const config = configFor(readBase(), { ...beta, live: { domain: 'sang.example.com', worker: 'today' } });
  expect(config).toMatchObject({
    services: [{ binding: 'LIVE', service: 'today' }],
    vars: { LIVE_SITE: 'https://sang.example.com' },
  });
  expect(JSON.stringify(config).split('today')).toHaveLength(2);
});

describe('two Sangs on one database and one bucket', () => {
  const of = (which: Which, shared: boolean, domain: string | null = null) =>
    configFor(readBase(), { ...beta, which, shared, domain, live: null, converter: 'image@sha256:1' });
  const bucketOf = (config: ReturnType<typeof of>) => config.r2_buckets.find((b) => b.binding === 'FILMS')?.bucket_name;

  it('gives the timer and the work on films to one of them, before the switch and after it', () => {
    for (const [shared, worker] of [
      [false, 'sang-beta'],
      [true, 'sang-stable'],
    ] as const) {
      const both = [of('beta', shared), of('stable', shared)];
      expect(both.filter(({ triggers }) => triggers.crons.length).map(({ name }) => name)).toEqual([worker]);
    }
    const after = of('beta', true);
    expect(after.durable_objects.bindings).toContainEqual({
      name: 'JOBS',
      class_name: 'FilmJob',
      script_name: 'sang-stable',
    });
    expect(after).not.toHaveProperty('containers');
    expect(after.vars).toMatchObject({ CONVERTER: 'yes' });
    expect(of('stable', true)).toHaveProperty('containers');
  });

  it('has both read the same films, and neither delete what it doesn’t know there', () => {
    for (const which of ['beta', 'stable'] as const) {
      const config = of(which, true);
      expect(bucketOf(config)).toBe('sang-films');
      expect(config.vars).not.toHaveProperty('SWEEPS');
      expect(config.d1_databases).toMatchObject([{ database_id: 'id' }]);
    }
    expect(of('stable', false).vars).not.toHaveProperty('SWEEPS');
  });

  it('leaves rooms with the Sang they are opened on', () => {
    const { bindings } = of('beta', true).durable_objects;
    expect(bindings.filter((one) => 'script_name' in one).map(({ name }) => name)).toEqual(['JOBS']);
  });

  it('has no address as long as another Worker has it', () => {
    expect(of('stable', true)).not.toHaveProperty('routes');
    expect(of('stable', true, 'sang.example.com')).toMatchObject({
      name: 'sang-stable',
      routes: [{ pattern: 'sang.example.com', custom_domain: true }],
    });
  });
});
